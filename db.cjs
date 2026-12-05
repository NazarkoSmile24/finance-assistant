const mysql = require('mysql2/promise');
const { readFileSync } = require('node:fs');

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  serverPublicKey: readFileSync(process.env.DB_PUBLIC_KEY_PATH, 'utf8'),
  database: process.env.DB_NAME,
  charset: 'utf8mb4',
  dateStrings: true,
});

module.exports = pool;