const { createApp } = require('./app');
const db = require('./db');

// First boot on an empty database (e.g. a fresh free-tier deploy): load demo data.
if (!db.prepare('SELECT COUNT(*) AS n FROM users').get().n && process.env.AUTO_SEED !== '0') {
  require('./seed').run();
}

const port = process.env.PORT || 3000;
createApp().listen(port, () => console.log(`Task tracker listening on :${port}`));
