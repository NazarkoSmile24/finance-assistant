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

// Зберігаємо вибрані фільтри в посиланнях і адресі форми.
app.use((req, res, next) => {
  const filters = new URLSearchParams();

  for (const name of ['categoryId', 'dateFrom', 'dateTo']) {
    const value = req.query[name];

    if (typeof value === 'string' && value !== '') {
      filters.set(name, value);
    }
  }

  res.locals.historyQuery = filters.size ? `?${filters}` : '';
  res.locals.expenseId = null;
  next();
});

app.get('/', async (req, res, next) => {
  try {
    const [categories] = await pool.query(
      'SELECT id, name FROM categories ORDER BY id'
    );

    const {
      categoryId: selectedCategoryId = '',
      dateFrom = '',
      dateTo = '',
    } = req.query;

    if (
      selectedCategoryId !== '' &&
      !categories.some(category => String(category.id) === selectedCategoryId)
    ) {
      return res.status(400).send('Невідома категорія витрат.');
    }

    const filters = { categories, selectedCategoryId, dateFrom, dateTo };

    // Порожня дата означає, що відповідну межу періоду не задано.
    const datesValid = [dateFrom, dateTo].every(
      date => typeof date === 'string' && (date === '' || isValidDate(date))
    );

    let filterError = '';

    if (!datesValid) {
      filterError = 'Вкажи коректні дати.';
    } else if (dateFrom && dateTo && dateFrom > dateTo) {
      filterError = 'Початкова дата має бути ранішою за кінцеву або збігатися з нею.';
    }

    if (filterError) {
      return res.status(400).render('index', {
        ...filters,
        expenses: [],
        filterError,
      });
    }

    let sql = `
      SELECT
        e.id,
        e.expense_date,
        e.description,
        e.amount,
        c.name AS category
      FROM expenses AS e
      JOIN categories AS c ON c.id = e.category_id
    `;

    const conditions = [];
    const params = [];

    if (selectedCategoryId) {
      conditions.push('e.category_id = ?');
      params.push(selectedCategoryId);
    }

    if (dateFrom) {
      conditions.push('e.expense_date >= ?');
      params.push(dateFrom);
    }

    if (dateTo) {
      conditions.push('e.expense_date <= ?');
      params.push(dateTo);
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }

    sql += ' ORDER BY e.expense_date DESC, e.id DESC';

    const [expenses] = await pool.execute(sql, params);

    res.render('index', { ...filters, expenses, filterError });
  } catch (error) {
    next(error);
  }
});

// Дає Express доступ до полів HTML-форми через req.body.
app.use(express.urlencoded({ extended: false }));

// Завантажуємо категорії і показуємо форму.
// Якщо користувач помилився, повертаємо введені ним значення.
async function showExpenseForm(res, form, error = '') {
  const [categories] = await pool.query(
    'SELECT id, name FROM categories ORDER BY id'
  );

  res.status(error ? 400 : 200).render('new-expense', {
    categories,
    form,
    error,
  });
}

// Відкриття форми із сьогоднішньою датою.
app.get('/expenses/new', async (req, res, next) => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');

  try {
    await showExpenseForm(res, {
      description: '',
      amount: '',
      expenseDate: `${year}-${month}-${day}`,
      categoryId: '',
    });
  } catch (error) {
    next(error);
  }
});

// Перевіряємо, що дата існує в календарі.
function isValidDate(value) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value;
}

// Перевіряємо номер витрати і для відкриття, і для збереження змін.
app.param('expenseId', (req, res, next, value) => {
  if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > 4294967295) {
    return res.status(404).send('Витрату не знайдено.');
  }

  res.locals.expenseId = value;
  next();
});

// Відкриваємо форму з даними вибраної витрати.
app.get('/expenses/:expenseId/edit', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(`
      SELECT description, amount, expense_date, category_id
      FROM expenses
      WHERE id = ?
    `, [req.params.expenseId]);

    const expense = rows[0];

    if (!expense) {
      return res.status(404).send('Витрату не знайдено.');
    }

    await showExpenseForm(res, {
      description: expense.description,
      amount: expense.amount.replace('.', ','),
      expenseDate: expense.expense_date,
      categoryId: String(expense.category_id),
    });
  } catch (error) {
    next(error);
  }
});

// Збереження витрати після натискання кнопки.
app.post(['/expenses', '/expenses/:expenseId/edit'], async (req, res, next) => {
  const form = {};

  for (const field of ['description', 'amount', 'expenseDate', 'categoryId']) {
    const value = req.body?.[field];
    form[field] = typeof value === 'string' ? value.trim() : '';
  }

  // І 75,50, і 75.50 передаємо в MySQL як десятковий рядок.
  const amount = form.amount.replace(',', '.');

  let error = '';

  if (!form.description || form.description.length > 255) {
    error = 'Введи опис витрати довжиною до 255 символів.';
  } else if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    error = 'Введи додатну суму до 9 999 999 999,99 грн, наприклад 75,50.';
  } else if (!isValidDate(form.expenseDate)) {
    error = 'Вибери коректну дату витрати.';
  } else if (!/^[1-9]\d{0,9}$/.test(form.categoryId)) {
    error = 'Вибери категорію зі списку.';
  }

  try {
    if (error) {
      await showExpenseForm(res, form, error);
      return;
    }

    if (req.params.expenseId) {
      const [result] = await pool.execute(`
    UPDATE expenses
    SET amount = ?,
        description = ?,
        expense_date = ?,
        category_id = ?
    WHERE id = ?
  `, [
        amount,
        form.description,
        form.expenseDate,
        form.categoryId,
        req.params.expenseId,
      ]);

      if (result.affectedRows === 0) {
        return res.status(404).send('Витрату не знайдено.');
      }

      return res.redirect(303, '/' + res.locals.historyQuery);
    }

    // Запис створюється лише тоді, коли вибрана категорія є в базі.
    const [result] = await pool.execute(`
      INSERT INTO expenses (amount, description, expense_date, category_id)
      SELECT ?, ?, ?, id
      FROM categories
      WHERE id = ?
    `, [amount, form.description, form.expenseDate, form.categoryId]);

    if (result.affectedRows === 0) {
      await showExpenseForm(res, form, 'Вибери доступну категорію зі списку.');
      return;
    }

    res.redirect(303, '/');
  } catch (error) {
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return showExpenseForm(res, form, 'Вибери доступну категорію зі списку.')
        .catch(next);
    }

    next(error);
  }
});

app.post('/expenses/:expenseId/delete', async (req, res, next) => {
  // Приймаємо видалення лише зі сторінки локального застосунку.
  const origin = req.get('Origin');

  if (
    origin !== `http://localhost:${port}` &&
    origin !== `http://127.0.0.1:${port}`
  ) {
    return res.status(403).send('Відкрий історію витрат і повтори дію.');
  }

  if (req.body?.confirmDelete !== 'yes') {
    return res.status(400).send('Потрібно підтвердити видалення.');
  }

  try {
    const [result] = await pool.execute(
      'DELETE FROM expenses WHERE id = ?',
      [req.params.expenseId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).send('Витрату не знайдено. Можливо, її вже видалено.');
    }

    res.redirect(303, '/' + res.locals.historyQuery);
  } catch (error) {
    next(error);
  }
});

// У браузері показуємо коротке повідомлення, а код помилки — у PowerShell.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  console.error('Помилка обробки запиту:', error.code ?? error.name);
  res.status(500).send('Не вдалося обробити запит. Перевір термінал сервера.');
});

app.listen(port, '127.0.0.1', () => {
  console.log(`Фінансовий помічник запущено: http://localhost:${port}`);
});