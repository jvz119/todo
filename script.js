const API_URL = "http://localhost:9098";

// ===============================
// ELEMENTS AND STATE
// ===============================

const taskForm = document.getElementById("task-form");
const taskInput = document.getElementById("task-input");
const taskList = document.getElementById("task-list");
const message = document.getElementById("message");
const dueDateInput = document.getElementById("due-date");
const reminderInput = document.getElementById("task-reminder");
const addButton = document.getElementById("add-task-button");
const sidebar = document.querySelector(".sidebar");
const newListButton = document.querySelector(".new-list-button");

let allTasks = [];
let customLists = [];
let currentView = "Tasks";

const isDone = t => t.completed === true || t.completed === 1 || t.completed === "1";
const isImportant = t => t.important === true || t.important === 1 || t.important === "1";


// ===============================
// HELPERS
// ===============================

function showMessage(text, isError = false) {
    message.textContent = text;
    message.style.color = isError ? "#dc3545" : "#2864d7";
}

async function api(path, method = "GET", body) {
    const response = await fetch(`${API_URL}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body)
    });

    if (!response.ok) {
        throw new Error("The server request failed.");
    }

    return response;
}

// Save changes to one task, then reload
async function saveChanges(id, changes, okText) {
    try {
        await api("/update", "PUT", [{ id, ...changes }]);
        if (okText) showMessage(okText);
    } catch (error) {
        console.error(error);
        showMessage("Could not save the change.", true);
    }

    await loadTasks();
}


// ===============================
// LOAD DATA
// ===============================

async function loadTasks() {
    try {
        allTasks = await (await api("/todos")).json();
        displayTasks();
    } catch (error) {
        console.error(error);
        showMessage("Unable to load tasks. Check that your backend is running.", true);
    }
}

async function loadLists() {
    try {
        const rows = await (await api("/lists")).json();
        customLists = rows.map(row => row.name);
        renderLists();
    } catch (error) {
        console.error(error);
    }
}


// ===============================
// DISPLAY TASKS
// ===============================

function displayTasks() {
    taskList.replaceChildren();
    document.querySelector(".page-title h1").textContent = currentView;

    let visibleTasks = allTasks;

    if (currentView === "Important") {
        visibleTasks = allTasks.filter(isImportant);
    } else if (customLists.includes(currentView)) {
        visibleTasks = allTasks.filter(task => task.list_name === currentView);
    }

    if (visibleTasks.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-message";
        empty.textContent = currentView === "Important"
            ? "No important tasks yet."
            : "No tasks here yet. Add a task to get started.";
        taskList.appendChild(empty);
        return;
    }

    visibleTasks.forEach(task => {
        const row = document.createElement("div");
        row.className = "task-row";
        row.dataset.id = task.todo_id;

        // Checkbox
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "task-checkbox";
        checkbox.checked = isDone(task);
        checkbox.setAttribute("aria-label", "Mark task completed");
        checkbox.addEventListener("change", () =>
            saveChanges(
                task.todo_id,
                { completed: checkbox.checked },
                checkbox.checked ? "Task completed." : "Task reopened."
            )
        );

        // Title
        const title = document.createElement("span");
        title.className = "task-title";
        title.textContent = task.task;
        if (checkbox.checked) title.classList.add("completed");

        // Due date
        const date = document.createElement("span");
        date.className = "task-due-date";

        if (task.due_date) {
            const due = new Date(String(task.due_date).slice(0, 10) + "T00:00:00");
            date.textContent = due.toLocaleDateString();

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            if (due < today && !isDone(task)) {
                date.classList.add("overdue");
                date.textContent += " (Overdue)";
            }
        } else {
            date.textContent = "—";
        }

        // Importance
        const importantButton = document.createElement("button");
        importantButton.type = "button";
        importantButton.className = "task-icon-button";
        importantButton.title = "Toggle importance";
        importantButton.innerHTML = isImportant(task)
            ? '<i class="fa-solid fa-star"></i>'
            : '<i class="fa-regular fa-star"></i>';
        importantButton.addEventListener("click", () =>
            saveChanges(task.todo_id, { important: !isImportant(task) }, "Importance updated.")
        );

        // Delete
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "task-icon-button delete-button";
        deleteButton.title = "Delete task";
        deleteButton.innerHTML = '<i class="fa-solid fa-trash"></i>';
        deleteButton.addEventListener("click", () => deleteTask(task.todo_id));

        row.append(checkbox, title, date, importantButton, deleteButton);
        taskList.appendChild(row);
    });
}


// ===============================
// ADD / EDIT / DELETE
// ===============================

taskForm.addEventListener("submit", async event => {
    event.preventDefault();

    const text = taskInput.value.trim();

    if (!text) {
        showMessage("Please enter a task.", true);
        return;
    }

    addButton.disabled = true;

    try {
        await api("/insert-task-info", "POST", [{
            task: text,
            completed: false,
            due_date: dueDateInput.value,
            reminder: reminderInput.value,
            important: currentView === "Important",
            list_name: customLists.includes(currentView) ? currentView : ""
        }]);

        taskForm.reset();
        showMessage("Task added successfully.");
        await loadTasks();
    } catch (error) {
        console.error(error);
        showMessage("Failed to add task.", true);
    } finally {
        addButton.disabled = false;
    }
});

async function deleteTask(id) {
    if (!confirm("Are you sure you want to delete this task?")) return;

    try {
        await api("/remove-task", "DELETE", { id });
        showMessage("Task deleted.");
    } catch (error) {
        console.error(error);
        showMessage("Could not delete the task.", true);
    }

    await loadTasks();
}

// Double-click a title to edit it
taskList.addEventListener("dblclick", event => {
    const title = event.target.closest(".task-title");

    if (!title || title.querySelector("input")) return;

    const row = title.closest(".task-row");
    const task = allTasks.find(t => String(t.todo_id) === row.dataset.id);

    if (!task) return;

    const input = document.createElement("input");
    input.type = "text";
    input.value = task.task;
    input.className = "task-edit-input";

    title.replaceChildren(input);
    input.focus();
    input.select();

    let finished = false;

    function save() {
        if (finished) return;
        finished = true;

        const newText = input.value.trim();

        if (!newText || newText === task.task) {
            displayTasks();
        } else {
            saveChanges(task.todo_id, { task: newText }, "Task updated.");
        }
    }

    input.addEventListener("keydown", e => {
        if (e.key === "Enter") {
            save();
        } else if (e.key === "Escape") {
            finished = true;
            displayTasks();
        }
    });

    input.addEventListener("blur", save);
});


// ===============================
// SIDEBAR: NAVIGATION, TOGGLE, LISTS
// ===============================

function highlightCurrentView() {
    sidebar.querySelectorAll(".sidebar-link").forEach(link => {
        const label = link.querySelector("span")?.textContent.trim();
        link.classList.toggle("active", label === currentView);
    });
}

function renderLists() {
    sidebar.querySelectorAll(".custom-list-link").forEach(link => link.remove());

    customLists.forEach(name => {
        const link = document.createElement("a");
        link.href = "#";
        link.className = "sidebar-link custom-list-link";
        link.innerHTML = '<i class="bi bi-list-ul"></i><span></span>';
        link.querySelector("span").textContent = name;
        newListButton.before(link);
    });

    highlightCurrentView();
}

// One handler for every sidebar link (including lists added later)
sidebar.addEventListener("click", event => {
    const link = event.target.closest(".sidebar-link");

    if (!link) return;

    event.preventDefault();

    const label = link.querySelector("span")?.textContent.trim();

    if (!label || label === "My Lists") return;

    currentView = label;
    highlightCurrentView();
    displayTasks();
});

// Open / close the sidebar
sidebar.querySelector(".menu-button").addEventListener("click", () => {
    sidebar.classList.toggle("collapsed");
});

newListButton.addEventListener("click", async () => {
    const name = prompt("Enter a name for your new list:")?.trim();

    if (!name) return;

    if (["important", "tasks", "my day", "planned", "my lists"].includes(name.toLowerCase())) {
        alert("Please choose a different name.");
        return;
    }

    if (customLists.some(list => list.toLowerCase() === name.toLowerCase())) {
        alert("That list already exists.");
        return;
    }

    try {
        await api("/lists", "POST", { name });
        customLists.push(name);
        currentView = name;
        renderLists();
        displayTasks();
    } catch (error) {
        console.error(error);
        showMessage("Could not create the list.", true);
    }
});


// ===============================
// GRID / LIST VIEW
// ===============================

function setView(isListView) {
    taskList.classList.toggle("list-view", isListView);
    taskList.classList.toggle("grid-view", !isListView);

    document.querySelectorAll(".view-button").forEach(button => {
        const buttonIsList = button.textContent.trim() === "List";
        button.classList.toggle("active", buttonIsList === isListView);
    });
}

document.querySelectorAll(".view-button").forEach(button => {
    button.addEventListener("click", () =>
        setView(button.textContent.trim() === "List")
    );
});

setView(true); // list is the default


// ===============================
// DUE DATE + REMINDER BUTTONS
// ===============================

const taskTools = document.querySelectorAll(".task-tool");

const toolFormatters = {
    "date": v => new Date(v + "T00:00:00").toLocaleDateString(),
    "datetime-local": v =>
        new Date(v).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
};

taskTools.forEach(tool => {
    const input = tool.querySelector("input");
    const text = document.createElement("span");
    tool.appendChild(text);

    const emptyText = input.type === "date" ? "Due date" : "Remind me";

    function refresh() {
        text.textContent = input.value ? toolFormatters[input.type](input.value) : emptyText;
        tool.classList.toggle("has-value", Boolean(input.value));
    }
    refresh();

    // keep focus inside the form so the options bar doesn't close
    tool.addEventListener("mousedown", event => event.preventDefault());

    tool.addEventListener("click", event => {
        event.preventDefault();
        input.focus();
        try { input.showPicker(); } catch (e) { /* older browsers */ }
    });

    input.addEventListener("change", () => {
        refresh();

        if (
            input.type === "datetime-local" &&
            input.value &&
            "Notification" in window &&
            Notification.permission === "default"
        ) {
            Notification.requestPermission();
        }
    });
});

// Clear the button labels after the form resets
taskForm.addEventListener("reset", () => {
    setTimeout(() => {
        taskTools.forEach(tool =>
            tool.querySelector("input").dispatchEvent(new Event("change"))
        );
    }, 0);
});


// ===============================
// REMINDERS (while the page is open)
// ===============================

function notifyReminder(title) {
    showMessage("Reminder: " + title);

    if ("Notification" in window && Notification.permission === "granted") {
        new Notification("To Do reminder", { body: title });
    }
}

function checkReminders() {
    const fired = JSON.parse(localStorage.getItem("firedReminders") || "[]");
    const now = Date.now();
    let changed = false;

    allTasks.forEach(task => {
        if (!task.reminder || isDone(task)) return;

        const key = task.todo_id + "|" + task.reminder;
        const when = new Date(String(task.reminder).replace(" ", "T")).getTime();

        if (fired.includes(key) || isNaN(when) || when > now) return;

        fired.push(key);
        changed = true;
        notifyReminder(task.task);
    });

    if (changed) {
        localStorage.setItem("firedReminders", JSON.stringify(fired));
    }
}

setInterval(checkReminders, 15000);
setTimeout(checkReminders, 2000);


// ===============================
// START THE APP
// ===============================

loadLists();
loadTasks();