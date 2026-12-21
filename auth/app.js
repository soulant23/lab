const express = require('express');

const app = express();
const PORT = 3000;

app.get('/api/auth/users', (req, res) => {
    res.send('Hello, World!');
});

app.get('/api/auth/health', (req, res) => {
    res.json({ status: 'UP' });
});

app.get('/api/auth/config', (req, res) => {
    res.json({
        LOG_LEVEL: process.env.LOG_LEVEL,
        NODE_ENV: process.env.NODE_ENV
    });
});

app.get('/api/auth/ready', (req, res) => {
    res.json({ status: 'READY' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});

let shuttingDown = false;
process.on('SIGTERM', () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('SIGTERM received, closing server...');
    server.close(() => {
        console.log('all requests finished, exit');
        process.exit(0);
    });
    // chốt chặn: nhỏ hơn terminationGracePeriodSeconds (60s)
    setTimeout(() => process.exit(1), 50000).unref();
});