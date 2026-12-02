let path = require("path");
let express = require("express");
let mysql = require("mysql2");
let cors = require("cors");
let app = express();
app.use(express.static(path.join(__dirname, "public")));
console.log("APP DIRECTORY:", __dirname);
console.log("PUBLIC DIRECTORY:", path.join(__dirname, "public"));
console.log("FILES:", require("fs").readdirSync(path.join(__dirname, "public")));
require('dotenv').config();


app.use(express.urlencoded({ extended: true }));
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;


const connection = mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true,
  port: process.env.DB_PORT || 3306,
   ssl: {
        minVersion: 'TLSv1.2'
    }
});
connection.connect((err) => {
    if (err) {
        console.log("Database connection failed:", err.message);
        return;
    }

    console.log("Connected to TiDB successfully!");

    app.listen(PORT, () => {
        console.log("Server running on " + PORT);
    });
});
// Columns the /update route is allowed to change
const EDITABLE = ["task", "completed", "due_date", "important", "reminder", "list_name"];

// "" -> NULL, and the browser's "2026-10-28T14:30" -> MySQL's "2026-10-28 14:30"
function clean(field, value) {
    if (value === "" || value === undefined) return null;
    if (field === "reminder") return String(value).replace("T", " ");
    return value;
}

// app.get("/", (req, res) => res.send("up and running..."));

app.get("/add-columns", (req, res) => {
    const columns = [
        "due_date DATE NULL",
        "important BOOLEAN DEFAULT FALSE",
        "reminder DATETIME NULL",
        "list_name VARCHAR(100) NULL"
    ];

    const report = [];
    let finished = 0;

    columns.forEach((column) => {
        connection.query(`ALTER TABLE todos ADD COLUMN ${column}`, (err) => {
            const name = column.split(" ")[0];

            if (!err) {
                report.push(`${name}: added`);
            } else if (err.code === "ER_DUP_FIELDNAME") {
                report.push(`${name}: already existed`);
            } else {
                report.push(`${name}: FAILED - ${err.message}`);
            }

            finished++;
            if (finished === columns.length) {
                res.send(report.join("<br>"));
            }
        });
    });
});
// ---------- CREATE TABLES (for a fresh database) ----------
app.get("/create-table", (req, res) => {
    const todosTable = `CREATE TABLE IF NOT EXISTS todos(
        todo_id int auto_increment,
        task VARCHAR(255) not null,
        completed BOOLEAN DEFAULT FALSE,
        due_date DATE NULL,
        important BOOLEAN DEFAULT FALSE,
        reminder DATETIME NULL,
        list_name VARCHAR(100) NULL,
        PRIMARY KEY (todo_id))`;

    const listsTable = `CREATE TABLE IF NOT EXISTS lists(
        list_id int auto_increment,
        name VARCHAR(100) not null unique,
        PRIMARY KEY (list_id))`;

    connection.query(todosTable, (err) => {
        if (err) {
            console.log(`ERROR FOUND: ${err}`);
            return res.send("table creation failed");
        }

        connection.query(listsTable, (err2) => {
            if (err2) {
                console.log(`ERROR FOUND: ${err2}`);
                return res.send("lists table creation failed");
            }

            console.log("tables created");
            res.send("tables created");
        });
    });
});


// ---------- TASKS: CREATE ----------
app.post("/insert-task-info", (req, res) => {
    const tasks = req.body;

    if (!Array.isArray(tasks) || tasks.length === 0) {
        return res.status(400).send("Send an array of tasks");
    }

    const values = tasks.map(t => [
        t.task,
        t.completed ?? false,
        clean("due_date", t.due_date),
        t.important ?? false,
        clean("reminder", t.reminder),
        clean("list_name", t.list_name)
    ]);

    const insertTask =
        "INSERT INTO todos (task, completed, due_date, important, reminder, list_name) VALUES ?";

    connection.query(insertTask, [values], (err, results) => {
        if (err) {
            console.log("ERROR FOUND:", err);
            return res.status(500).send("Task insertion failed");
        }

        res.send(`${results.affectedRows} tasks inserted successfully`);
    });
});


// ---------- TASKS: READ ----------
app.get("/todos", (req, res) => {
    connection.query("SELECT * FROM todos", (err, results) => {
        if (err) {
            console.log(err);
            return res.status(500).send("Failed to retrieve tasks");
        }

        res.send(results);
    });
});


// ---------- TASKS: UPDATE (any of the editable columns) ----------
app.put("/update", (req, res) => {
    const tasks = req.body;

    if (!Array.isArray(tasks) || tasks.length === 0) {
        return res.status(400).send("Send an array of tasks");
    }

    let done = 0;
    let failed = false;

    const finish = () => {
        done++;
        if (done === tasks.length && !failed) {
            res.send(`${done} task updates processed`);
        }
    };

    tasks.forEach((item) => {
        const fields = EDITABLE.filter(f => item[f] !== undefined);

        if (fields.length === 0) return finish();

        const sql = `UPDATE todos SET ${fields.map(f => `${f} = ?`).join(", ")} WHERE todo_id = ?`;
        const params = [...fields.map(f => clean(f, item[f])), item.id];

        connection.query(sql, params, (err) => {
            if (err) {
                console.log(err);
                if (!failed) {
                    failed = true;
                    res.status(500).send("Task update failed");
                }
                return;
            }

            finish();
        });
    });
});


// ---------- TASKS: DELETE ----------
app.delete("/remove-task", (req, res) => {
    const { id } = req.body;

    connection.query("DELETE FROM todos WHERE todo_id = ?", [id], (err, result) => {
        if (err) {
            console.log(err);
            return res.status(500).send("Task deletion failed");
        }

        if (result.affectedRows === 0) {
            return res.status(404).send("Task not found");
        }

        console.log(result.affectedRows + " record(s) deleted");
        res.send("Task deleted successfully");
    });
});


// ---------- LISTS ----------
app.get("/lists", (req, res) => {
    connection.query("SELECT name FROM lists ORDER BY list_id", (err, results) => {
        if (err) {
            console.log(err);
            return res.status(500).send("Failed to retrieve lists");
        }

        res.send(results);
    });
});

app.post("/lists", (req, res) => {
    const name = (req.body.name || "").trim();

    if (!name) {
        return res.status(400).send("List name is required");
    }

    connection.query("INSERT IGNORE INTO lists (name) VALUES (?)", [name], (err) => {
        if (err) {
            console.log(err);
            return res.status(500).send("List creation failed");
        }

        res.send("List created");
    });
});