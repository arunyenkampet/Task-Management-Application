
const API = "/api/activities";

let activities = [];
let editingId = null;
let weekOffset = 0;
let activeSection = "today";
let notifiedTasks = new Set();

function localDate(value) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

const todayString = () => localDate(new Date());


// ---------------- INITIALIZE ----------------

document.addEventListener("DOMContentLoaded", () => {
    updateGreetingAndDate();
    applySavedTheme();

    document.getElementById("activityDate").value = todayString();

    document.getElementById("taskForm").addEventListener(
        "submit",
        saveActivity
    );

    loadToday();
    loadStreak();
});


function updateGreetingAndDate() {
    const now = new Date();
    const hour = now.getHours();

    document.getElementById("greeting").textContent =
        hour < 12 ? "Good morning! ☀" :
        hour < 17 ? "Good afternoon! 🌤" :
        "Good evening! 🌙";

    document.getElementById("currentDate").textContent =
        now.toLocaleDateString("en-IN", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
}


// ---------------- DARK MODE ----------------

function applySavedTheme() {
    const dark = localStorage.getItem("myPlannerTheme") === "dark";

    document.body.classList.toggle("dark-mode", dark);

    updateThemeButton(dark);
}


function updateThemeButton(dark) {
    const button = document.getElementById("themeToggle");

    if (button) {
        button.textContent = dark ? "☀️ Light mode" : "🌙 Dark mode";
    }
}


function toggleTheme() {
    const dark = !document.body.classList.contains("dark-mode");

    document.body.classList.toggle("dark-mode", dark);

    localStorage.setItem(
        "myPlannerTheme",
        dark ? "dark" : "light"
    );

    updateThemeButton(dark);
}


// ---------------- API REQUEST ----------------

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    if (!response.ok) {
        let message = "Something went wrong";

        try {
            const error = await response.json();
            message = error.detail || message;
        } catch (_) {}

        throw new Error(message);
    }

    return response.json();
}


// ---------------- TODAY ----------------

async function loadToday() {
    try {
        activities = await apiRequest(
            `${API}?activity_date=${todayString()}`
        );

        renderTasks();
        updateStats();

    } catch (error) {
        alert(error.message);
    }
}


function renderTasks() {
    const list = document.getElementById("taskList");

    if (!activities.length) {
        list.innerHTML = `
            <div class="empty">
                <h3>No activities yet!</h3>
                <p>Add your first activity to start planning.</p>
            </div>
        `;
        return;
    }

    list.innerHTML = activities.map(task => `
        <div class="task-card ${task.completed ? "completed" : ""}"
             id="task-${task.id}">

            <input
                class="task-check"
                type="checkbox"
                ${task.completed ? "checked" : ""}
                onchange="toggleTask(${task.id}, this.checked)"
            >

            <div class="task-info">
                <h3>
                    ${escapeHTML(task.title)}
                    ${
                        task.repeat_type !== "none"
                        ? `<span class="repeat-tag">
                            ${task.repeat_type === "daily" ? "DAILY" : "WEEKLY"}
                           </span>`
                        : ""
                    }
                </h3>

                <p>${escapeHTML(task.notes || "No notes added")}</p>
            </div>

            <span class="task-time">
                ${escapeHTML(task.activity_time)}
            </span>

            <div class="task-actions">
                <button onclick="editTask(${task.id})" title="Edit">✏️</button>
                <button onclick="deleteTask(${task.id})" title="Delete">🗑️</button>
            </div>

        </div>
    `).join("");
}


// Prevent user-entered text from being interpreted as HTML.

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}


// ---------------- STATISTICS ----------------

function updateStats() {
    const total = activities.length;

    const completed = activities.filter(
        task => task.completed
    ).length;

    const percentage = total
        ? Math.round(completed / total * 100)
        : 0;

    document.getElementById("totalTasks").textContent = total;
    document.getElementById("completedTasks").textContent = completed;
    document.getElementById("pendingTasks").textContent = total - completed;

    document.getElementById("progressText").textContent =
        `${percentage}%`;

    document.getElementById("progressBar").style.width =
        `${percentage}%`;
}


// ---------------- ADD / EDIT FORM ----------------

function openForm() {
    editingId = null;

    document.getElementById("formTitle").textContent =
        "Add new activity";

    document.getElementById("taskForm").reset();

    document.getElementById("activityDate").value =
        todayString();

    document.getElementById("repeatType").value = "none";

    document.getElementById("activityForm").classList.remove("hidden");

    document.getElementById("activityForm").scrollIntoView({
        behavior: "smooth"
    });
}


function closeForm() {
    document.getElementById("activityForm").classList.add("hidden");
}


async function saveActivity(event) {
    event.preventDefault();

    const data = {
        title: document.getElementById("title").value.trim(),
        activity_date: document.getElementById("activityDate").value,
        activity_time: document.getElementById("activityTime").value,
        repeat_type: document.getElementById("repeatType").value,
        notes: document.getElementById("notes").value
    };

    try {
        if (editingId !== null) {
            await apiRequest(`${API}/${editingId}`, {
                method: "PUT",
                body: JSON.stringify(data)
            });
        } else {
            await apiRequest(API, {
                method: "POST",
                body: JSON.stringify(data)
            });
        }

        closeForm();

        await refreshCurrentSection();

    } catch (error) {
        alert(error.message);
    }
}


function editTask(id) {
    const task = activities.find(item => item.id === id);

    if (!task) return;

    editingId = id;

    document.getElementById("formTitle").textContent =
        "Edit activity";

    document.getElementById("title").value = task.title;

    document.getElementById("activityDate").value =
        task.activity_date;

    document.getElementById("activityTime").value =
        task.activity_time;

    document.getElementById("repeatType").value =
        task.repeat_type || "none";

    document.getElementById("notes").value =
        task.notes || "";

    document.getElementById("activityForm").classList.remove("hidden");

    document.getElementById("activityForm").scrollIntoView({
        behavior: "smooth"
    });
}


// ---------------- COMPLETION + ACHIEVEMENTS ----------------

async function toggleTask(id, wasChecked) {
    try {
        await apiRequest(
            `${API}/${id}/complete?activity_date=${todayString()}`,
            { method: "PATCH" }
        );

        if (wasChecked) {
            showAchievement(id);
        }

        await refreshCurrentSection();

    } catch (error) {
        alert(error.message);
    }
}


function showAchievement(taskId) {
    const toast = document.getElementById("achievementToast");

    const card = document.getElementById(`task-${taskId}`);

    document.getElementById("achievementTitle").textContent =
        "Great job! 🏆";

    document.getElementById("achievementMessage").textContent =
        "You completed an activity! Keep going!";

    toast.classList.remove("show");

    // Restart the popup animation.
    void toast.offsetWidth;

    toast.classList.add("show");

    if (card) {
        card.classList.add("just-completed");
    }

    const rect = card
        ? card.getBoundingClientRect()
        : {
            left: window.innerWidth / 2,
            top: window.innerHeight / 2,
            width: 0,
            height: 0
        };

    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;

    // Create golden spark particles.
    for (let i = 0; i < 22; i++) {
        const spark = document.createElement("i");

        spark.className = "spark";

        spark.style.left = `${originX}px`;
        spark.style.top = `${originY}px`;

        const angle = (Math.PI * 2 * i) / 22;
        const distance = 35 + Math.random() * 75;

        spark.style.setProperty(
            "--dx",
            `${Math.cos(angle) * distance}px`
        );

        spark.style.setProperty(
            "--dy",
            `${Math.sin(angle) * distance}px`
        );

        document.body.appendChild(spark);

        setTimeout(() => spark.remove(), 950);
    }

    setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);

    setTimeout(() => {
        if (card) {
            card.classList.remove("just-completed");
        }
    }, 800);
}


// ---------------- DELETE ----------------

async function deleteTask(id) {
    if (!confirm("Are you sure you want to delete this activity?")) {
        return;
    }

    try {
        await apiRequest(`${API}/${id}`, {
            method: "DELETE"
        });

        await refreshCurrentSection();

    } catch (error) {
        alert(error.message);
    }
}


// ---------------- NAVIGATION ----------------

function showSection(section, button) {
    activeSection = section;

    document.querySelectorAll(".section").forEach(item => {
        item.classList.add("hidden");
    });

    document.getElementById(section).classList.remove("hidden");

    document.querySelectorAll(".nav-btn").forEach(item => {
        item.classList.remove("active");
    });

    button.classList.add("active");

    closeForm();

    refreshCurrentSection();
}


async function refreshCurrentSection() {
    if (activeSection === "today") {
        await loadToday();
        await loadStreak();
    }

    if (activeSection === "week") {
        await loadWeek();
    }

    if (activeSection === "history") {
        await loadHistory();
    }
}


// ---------------- WEEKLY SCHEDULE ----------------

function changeWeek(days) {
    weekOffset += days;
    loadWeek();
}


async function loadWeek() {
    try {
        const start = new Date();

        start.setDate(
            start.getDate() - start.getDay() + weekOffset
        );

        start.setHours(12, 0, 0, 0);

        const startString = localDate(start);

        const end = new Date(start);

        end.setDate(end.getDate() + 6);

        document.getElementById("weekTitle").textContent =
            start.toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short"
            }) + " - " +
            end.toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric"
            });

        const tasks = await apiRequest(
            `/api/week?start_date=${startString}`
        );

        const container = document.getElementById("weekList");

        container.innerHTML = "";

        for (let i = 0; i < 7; i++) {
            const day = new Date(start);

            day.setDate(start.getDate() + i);

            const dayString = localDate(day);

            const dayTasks = tasks.filter(
                task => task.occurrence_date === dayString
            );

            const items = dayTasks.map(task => `
                <div class="week-item ${task.completed ? "done" : ""}">
                    <span>
                        ${escapeHTML(task.title)}
                        ${task.repeat_type !== "none" ? " ↻" : ""}
                    </span>

                    <span>
                        ${escapeHTML(task.activity_time)}
                        ${task.completed ? "✓" : ""}
                    </span>
                </div>
            `).join("");

            container.innerHTML += `
                <div class="week-day">
                    <h3>
                        ${day.toLocaleDateString("en-IN", {
                            weekday: "long",
                            day: "numeric",
                            month: "short"
                        })}
                    </h3>

                    ${items || "<p>No activities planned.</p>"}
                </div>
            `;
        }

    } catch (error) {
        alert(error.message);
    }
}


// ---------------- HISTORY ----------------

async function loadHistory() {
    try {
        const history = await apiRequest("/api/history");

        const container = document.getElementById("historyList");

        if (!history.length) {
            container.innerHTML =
                '<div class="empty">No activity history available yet.</div>';

            return;
        }

        container.innerHTML = history.map(day => {
            const total = day.total || 0;
            const completed = day.completed || 0;

            const percentage = total
                ? Math.round(completed / total * 100)
                : 0;

            return `
                <div class="history-card">
                    <div>
                        <h3>${escapeHTML(day.activity_date)}</h3>

                        <p>
                            ${completed} completed out of
                            ${total} activities
                        </p>
                    </div>

                    <span class="history-percent">
                        ${percentage}%
                    </span>
                </div>
            `;
        }).join("");

    } catch (error) {
        alert(error.message);
    }
}


// ---------------- STREAK ----------------

async function loadStreak() {
    try {
        const result = await apiRequest("/api/streak");

        document.getElementById("streak").textContent =
            result.streak +
            (result.streak === 1 ? " day" : " days");

    } catch (error) {
        console.error(error);
    }
}


// ---------------- REMINDERS ----------------

async function enableReminders() {
    if (!("Notification" in window)) {
        alert("Your browser does not support notifications.");
        return;
    }

    const permission = await Notification.requestPermission();

    if (permission === "granted") {
        alert("Reminders enabled! Keep this website open.");
        checkReminders();
    } else {
        alert("Please allow notifications in your browser settings.");
    }
}


async function checkReminders() {
    if (
        !("Notification" in window) ||
        Notification.permission !== "granted"
    ) {
        return;
    }

    try {
        const dateKey = todayString();

        const tasks = await apiRequest(
            `${API}?activity_date=${dateKey}`
        );

        const now = new Date();

        tasks.forEach(task => {
            if (task.completed) return;

            const key = `${task.id}-${dateKey}`;

            if (notifiedTasks.has(key)) return;

            const [hours, minutes] = task.activity_time
                .split(":")
                .map(Number);

            const scheduled = new Date();

            scheduled.setHours(hours, minutes, 0, 0);

            const difference =
                scheduled.getTime() - now.getTime();

            // Reminder five minutes before the activity.
            if (
                difference <= 5 * 60 * 1000 &&
                difference >= 0
            ) {
                new Notification("Upcoming activity 🔔", {
                    body: `${task.title} starts in 5 minutes!`
                });

                notifiedTasks.add(key);
            }
        });

    } catch (error) {
        console.error("Reminder error:", error);
    }
}


setInterval(checkReminders, 30000);
