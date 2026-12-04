const express = require('express');
const mysql = require('mysql2/promise');
const path = require('node:path');
const { readFileSync } = require('node:fs');

const app = express();
const port = 3000;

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

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.get('/', async (req, res) => {
  try {
    const [expenses] = await pool.query(`
      SELECT
        e.expense_date,
        e.description,
        e.amount,
        c.name AS category
      FROM expenses AS e
      JOIN categories AS c ON c.id = e.category_id
      ORDER BY e.expense_date DESC, e.id DESC
    `);

    res.render('index', { expenses });
  } catch (error) {
    console.error('Помилка завантаження витрат:', error.code);
    res.status(500).send('Не вдалося завантажити витрати з бази даних.');
  }
});

app.listen(port, '127.0.0.1', () => {
  console.log(`Фінансовий помічник запущено: http://localhost:${port}`);
});