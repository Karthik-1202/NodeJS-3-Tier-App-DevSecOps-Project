const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const client = require('prom-client');

const app = express();
const port = process.env.PORT || 5000;
const metricsPort = process.env.METRICS_PORT || 9464;

// The image keeps the UI in server/public; a local checkout keeps it in client/public.
const imageUi = path.join(__dirname, 'public');
const uiDir = fs.existsSync(imageUi) ? imageUi : path.join(__dirname, '../client/public');

app.use(cors());
app.use(express.json());

// Prometheus metrics
client.collectDefaultMetrics();
const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status'],
});
app.use((req, res, next) => {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    end({ method: req.method, route: req.route ? req.route.path : 'static', status: res.statusCode });
  });
  next();
});

// A pool reconnects by itself if MySQL restarts
const db = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'appuser',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'test_db',
  connectionLimit: 10,
  // MySQL 8 logins need this without TLS. Enable it only for traffic inside the cluster.
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
});

const createUsersTable = `
  CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    role ENUM('Admin', 'User') NOT NULL
  )
`;

let ready = false;
function initDatabase() {
  db.query(createUsersTable, (err) => {
    if (err) {
      console.error('Database not ready, retrying in 5s:', err.message);
      setTimeout(initDatabase, 5000);
      return;
    }
    ready = true;
    console.log('Users table initialized or already exists.');
  });
}
initDatabase();

// Liveness: the process is up. Readiness: the database answers.
app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
app.get('/readyz', (req, res) => {
  if (!ready) return res.status(503).json({ status: 'starting' });
  db.query('SELECT 1', (err) => {
    if (err) return res.status(503).json({ status: 'database unavailable' });
    res.json({ status: 'ready' });
  });
});

// API routes
app.get('/api/users', (req, res) => {
  db.query('SELECT * FROM users', (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

app.post('/api/users', (req, res) => {
  const { name, email, role } = req.body;
  db.query('INSERT INTO users (name, email, role) VALUES (?, ?, ?)', [name, email, role], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.status(201).json({ id: results.insertId, name, email, role });
  });
});

app.put('/api/users/:id', (req, res) => {
  const { id } = req.params;
  const { name, email, role } = req.body;
  db.query('UPDATE users SET name = ?, email = ?, role = ? WHERE id = ?', [name, email, role, id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id, name, email, role });
  });
});

app.delete('/api/users/:id', (req, res) => {
  db.query('DELETE FROM users WHERE id = ?', [req.params.id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'User deleted successfully' });
  });
});

// UI
app.use(express.static(uiDir));
app.get('*', (req, res) => res.sendFile(path.join(uiDir, 'index.html')));

const server = app.listen(port, () => console.log(`Server is running on port ${port}`));

// Metrics use their own port, so the public load balancer never exposes them
const metricsApp = express();
metricsApp.get('/metrics', async (req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});
const metricsServer = metricsApp.listen(metricsPort);

// Kubernetes sends SIGTERM before it stops a pod
process.on('SIGTERM', () => {
  setTimeout(() => process.exit(0), 10000).unref();
  metricsServer.close();
  server.close(() => db.end(() => process.exit(0)));
});
