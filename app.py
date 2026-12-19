
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel
from datetime import date, datetime, timedelta
import sqlite3

app = FastAPI(title="My Daily Planner")
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")
DB_NAME = "planner.db"


def get_db():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def initialize_database():
    conn = get_db()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS activities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            activity_date TEXT NOT NULL,
            activity_time TEXT NOT NULL,
            notes TEXT DEFAULT '',
            completed INTEGER DEFAULT 0,
            completed_at TEXT
        )
    """)

    # Add repeat_type safely without deleting existing activities.
    columns = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(activities)")
    }

    if "repeat_type" not in columns:
        conn.execute("""
            ALTER TABLE activities
            ADD COLUMN repeat_type TEXT NOT NULL DEFAULT 'none'
        """)

    # Store completion separately for each day of recurring tasks.
    conn.execute("""
        CREATE TABLE IF NOT EXISTS activity_completions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            activity_id INTEGER NOT NULL,
            occurrence_date TEXT NOT NULL,
            completed INTEGER NOT NULL DEFAULT 0,
            completed_at TEXT,
            UNIQUE(activity_id, occurrence_date),
            FOREIGN KEY(activity_id)
                REFERENCES activities(id) ON DELETE CASCADE
        )
    """)

    conn.commit()
    conn.close()


initialize_database()


class Activity(BaseModel):
    title: str
    activity_date: str
    activity_time: str
    notes: str = ""
    repeat_type: str = "none"


class ActivityUpdate(Activity):
    pass


def validate_activity(activity):
    if not activity.title.strip():
        raise HTTPException(400, "Activity title is required")

    try:
        date.fromisoformat(activity.activity_date)
        datetime.strptime(activity.activity_time, "%H:%M")
    except ValueError:
        raise HTTPException(400, "Invalid date or time")

    if activity.repeat_type not in {"none", "daily", "weekly"}:
        raise HTTPException(400, "Invalid repeat option")


def activities_for_date(target_date: date):
    target = target_date.isoformat()
    weekday = target_date.weekday()

    conn = get_db()

    rows = conn.execute("""
        SELECT * FROM activities
        WHERE
            (repeat_type = 'none' AND activity_date = ?)
            OR
            (repeat_type = 'daily' AND activity_date <= ?)
            OR
            (
                repeat_type = 'weekly'
                AND activity_date <= ?
                AND CAST(strftime('%w', activity_date) AS INTEGER) = ?
            )
        ORDER BY activity_time
    """, (
        target,
        target,
        target,
        (weekday + 1) % 7
    )).fetchall()

    results = []

    for row in rows:
        item = dict(row)
        item["occurrence_date"] = target

        if item.get("repeat_type", "none") != "none":
            completion = conn.execute("""
                SELECT completed, completed_at
                FROM activity_completions
                WHERE activity_id = ?
                AND occurrence_date = ?
            """, (
                item["id"],
                target
            )).fetchone()

            item["completed"] = (
                completion["completed"] if completion else 0
            )

            item["completed_at"] = (
                completion["completed_at"] if completion else None
            )

        results.append(item)

    conn.close()
    return results


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return templates.TemplateResponse(
        request=request,
        name="index.html"
    )


@app.get("/api/activities")
def get_activities(activity_date: str = None):
    if activity_date:
        try:
            target = date.fromisoformat(activity_date)
        except ValueError:
            raise HTTPException(400, "Invalid date")

        return activities_for_date(target)

    conn = get_db()

    rows = conn.execute("""
        SELECT * FROM activities
        ORDER BY activity_date, activity_time
    """).fetchall()

    conn.close()

    return [dict(row) for row in rows]


@app.post("/api/activities")
def add_activity(activity: Activity):
    validate_activity(activity)

    conn = get_db()

    cursor = conn.execute("""
        INSERT INTO activities
        (title, activity_date, activity_time, notes, repeat_type)
        VALUES (?, ?, ?, ?, ?)
    """, (
        activity.title.strip(),
        activity.activity_date,
        activity.activity_time,
        activity.notes,
        activity.repeat_type
    ))

    conn.commit()
    activity_id = cursor.lastrowid
    conn.close()

    return {
        "message": "Activity added",
        "id": activity_id
    }


@app.put("/api/activities/{activity_id}")
def update_activity(activity_id: int, activity: ActivityUpdate):
    validate_activity(activity)

    conn = get_db()

    result = conn.execute("""
        UPDATE activities
        SET title = ?,
            activity_date = ?,
            activity_time = ?,
            notes = ?,
            repeat_type = ?
        WHERE id = ?
    """, (
        activity.title.strip(),
        activity.activity_date,
        activity.activity_time,
        activity.notes,
        activity.repeat_type,
        activity_id
    ))

    conn.commit()
    conn.close()

    if result.rowcount == 0:
        raise HTTPException(404, "Activity not found")

    return {"message": "Activity updated"}


@app.patch("/api/activities/{activity_id}/complete")
def complete_activity(
    activity_id: int,
    activity_date: str = None
):
    conn = get_db()

    row = conn.execute("""
        SELECT * FROM activities WHERE id = ?
    """, (activity_id,)).fetchone()

    if row is None:
        conn.close()
        raise HTTPException(404, "Activity not found")

    occurrence = activity_date or row["activity_date"]

    try:
        date.fromisoformat(occurrence)
    except ValueError:
        conn.close()
        raise HTTPException(400, "Invalid date")

    now = datetime.now().isoformat(timespec="seconds")

    if row["repeat_type"] in ("daily", "weekly"):

        previous = conn.execute("""
            SELECT completed
            FROM activity_completions
            WHERE activity_id = ?
            AND occurrence_date = ?
        """, (
            activity_id,
            occurrence
        )).fetchone()

        new_status = (
            0 if previous and previous["completed"] else 1
        )

        conn.execute("""
            INSERT INTO activity_completions
            (activity_id, occurrence_date, completed, completed_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(activity_id, occurrence_date)
            DO UPDATE SET
                completed = excluded.completed,
                completed_at = excluded.completed_at
        """, (
            activity_id,
            occurrence,
            new_status,
            now if new_status else None
        ))

    else:
        new_status = 0 if row["completed"] else 1

        conn.execute("""
            UPDATE activities
            SET completed = ?, completed_at = ?
            WHERE id = ?
        """, (
            new_status,
            now if new_status else None,
            activity_id
        ))

    conn.commit()
    conn.close()

    return {
        "completed": new_status,
        "occurrence_date": occurrence
    }


@app.delete("/api/activities/{activity_id}")
def delete_activity(activity_id: int):
    conn = get_db()

    conn.execute("""
        DELETE FROM activity_completions
        WHERE activity_id = ?
    """, (activity_id,))

    result = conn.execute("""
        DELETE FROM activities WHERE id = ?
    """, (activity_id,))

    conn.commit()
    conn.close()

    if result.rowcount == 0:
        raise HTTPException(404, "Activity not found")

    return {"message": "Activity deleted"}


@app.get("/api/week")
def weekly_schedule(start_date: str):
    try:
        start = date.fromisoformat(start_date)
    except ValueError:
        raise HTTPException(400, "Invalid date")

    output = []

    for offset in range(7):
        output.extend(
            activities_for_date(start + timedelta(days=offset))
        )

    return output


@app.get("/api/history")
def activity_history():
    today = date.today()

    conn = get_db()

    first = conn.execute("""
        SELECT MIN(activity_date) AS first_date
        FROM activities
    """).fetchone()["first_date"]

    conn.close()

    if not first:
        return []

    start = max(
        date.fromisoformat(first),
        today - timedelta(days=364)
    )

    history = []
    current = start

    while current <= today:
        tasks = activities_for_date(current)

        if tasks:
            total = len(tasks)
            completed = sum(
                1 for task in tasks if task["completed"]
            )

            history.append({
                "activity_date": current.isoformat(),
                "total": total,
                "completed": completed
            })

        current += timedelta(days=1)

    return list(reversed(history))


@app.get("/api/streak")
def get_streak():
    today = date.today()

    conn = get_db()

    first = conn.execute("""
        SELECT MIN(activity_date) AS first_date
        FROM activities
    """).fetchone()["first_date"]

    conn.close()

    if not first:
        return {"streak": 0}

    start = max(
        date.fromisoformat(first),
        today - timedelta(days=364)
    )

    completed_days = set()
    current = start

    while current <= today:
        tasks = activities_for_date(current)

        if tasks and all(task["completed"] for task in tasks):
            completed_days.add(current.isoformat())

        current += timedelta(days=1)

    check_day = (
        today if today.isoformat() in completed_days
        else today - timedelta(days=1)
    )

    streak = 0

    while check_day.isoformat() in completed_days:
        streak += 1
        check_day -= timedelta(days=1)

    return {"streak": streak}
