const express = require('express');
const path = require('node:path');
const pool = require('./db.cjs');

const { suggestCategory } = require('./categorize.cjs');
const { createHmac, randomBytes } = require('node:crypto');

const suggestionKey = randomBytes(32);

// Підпис пов’язує пропозицію ШІ з конкретним описом витрати.
function signSuggestion(description, categoryId) {
  return createHmac('sha256', suggestionKey)
    .update(JSON.stringify([description, String(categoryId)]))
    .digest('hex');
}

const app = express();
const port = 3000;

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

app.use('/balans', express.static(path.join(__dirname, 'public', 'balans')));
app.get('/', (req, res) => {
  if (res.locals.historyQuery) return res.redirect('/finances' + res.locals.historyQuery);
  res.render('home');
});

app.get(['/finances', '/statistics'], async (req, res, next) => {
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

    const today = new Date().toLocaleDateString('sv-SE');
    let overview = null;
    if (req.path === '/finances') {
      const month = req.query.month ?? today.slice(0, 7);
      if (typeof month !== 'string' || !isValidDate(month + '-01')) {
        return res.status(400).send('Некоректний місяць.');
      }
      const start = month + '-01';
      const [daily] = await pool.execute(`
        SELECT DAY(expense_date) AS day, SUM(amount) AS total, COUNT(*) AS entries
        FROM expenses
        WHERE expense_date >= ? AND expense_date < DATE_ADD(?, INTERVAL 1 MONTH)
        GROUP BY DAY(expense_date)
      `, [start, start]);
      const [year, number] = month.split('-').map(Number);
      const days = Array(new Date(year, number, 0).getDate()).fill(0);
      let count = 0;
      for (const row of daily) {
        days[row.day - 1] = Math.round(Number(row.total) * 100);
        count += Number(row.entries);
      }
      overview = { month, days, count, total: days.reduce((a, b) => a + b, 0) / 100 };
    }
    Object.assign(filters, { today, overview });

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

    const where = conditions.length > 0
      ? ' WHERE ' + conditions.join(' AND ')
      : '';

    if (req.path === '/statistics') {
      const [summary] = await pool.execute(`
    SELECT
      c.name AS category,
      SUM(e.amount) AS categoryTotal,
      SUM(SUM(e.amount)) OVER () AS grandTotal
    FROM expenses AS e
    JOIN categories AS c ON c.id = e.category_id
    ${where}
    GROUP BY c.id, c.name
    ORDER BY categoryTotal DESC, c.name
  `, params);

      const grandTotal = summary[0]?.grandTotal ?? '0.00';

      return res.render('statistics', {
        summary,
        grandTotal,
        dateFrom,
        dateTo,
        categoryName: categories.find(
          item => String(item.id) === selectedCategoryId
        )?.name ?? 'Усі категорії',
      });
    }

    sql += where;

    sql += ' ORDER BY e.expense_date DESC, e.id DESC';

    const [expenses] = await pool.execute(sql, params);

    res.render('index', { ...filters, expenses, filterError });
  } catch (error) {
    next(error);
  }
});

// Дає Express доступ до полів HTML-форми через req.body.
app.use(express.urlencoded({ extended: false }));

app.post('/expenses/suggest', async (req, res) => {
  const origin = req.get('Origin');

  if (
    origin !== `http://localhost:${port}` &&
    origin !== `http://127.0.0.1:${port}`
  ) {
    return res.status(403).json({
      error: 'Відкрий форму в локальному застосунку й повтори запит.',
    });
  }

  const description = typeof req.body?.description === 'string'
    ? req.body.description.trim()
    : '';

  if (!description || description.length > 255) {
    return res.status(400).json({
      error: 'Введи опис витрати довжиною до 255 символів.',
    });
  }

  try {
    const category = await suggestCategory(description);

    res.json({
      categoryId: category.id,
      categoryName: category.name,
      signature: signSuggestion(description, category.id),
    });
  } catch (error) {
    console.error('Помилка категоризації:', error.cause?.code ?? error.message);

    const message = error.name === 'TimeoutError'
      ? 'Модель не відповіла за 90 секунд. Повтори запит або вибери категорію вручну.'
      : 'Не вдалося визначити категорію. Перевір Ollama або вибери категорію вручну.';

    res.status(503).json({ error: message });
  }
});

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

  if (!req.params.expenseId && req.body?.suggestedCategoryId) {
    const { suggestedCategoryId, suggestionSignature } = req.body;

    if (
      typeof suggestedCategoryId !== 'string' ||
      suggestionSignature !== signSuggestion(form.description, suggestedCategoryId)
    ) {
      return showExpenseForm(
        res,
        form,
        'Пропозиція ШІ застаріла. Визнач категорію ще раз або збережи вибрану вручну.'
      ).catch(next);
    }

    form.suggestedCategoryId = suggestedCategoryId;
    form.suggestionSignature = suggestionSignature;
  }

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
        SET suggested_category_id = CASE
              WHEN CAST(description AS BINARY) = CAST(? AS BINARY)
              THEN suggested_category_id
              ELSE NULL
            END,
          amount = ?,
          description = ?,
          expense_date = ?,
          category_id = ?
        WHERE id = ?
      `, [
        form.description,
        amount,
        form.description,
        form.expenseDate,
        form.categoryId,
        req.params.expenseId,
      ]);

      if (result.affectedRows === 0) {
        return res.status(404).send('Витрату не знайдено.');
      }

      return res.redirect(303, '/finances' + res.locals.historyQuery + '#history');
    }

    // Запис створюється лише тоді, коли вибрана категорія є в базі.
    const [result] = await pool.execute(`
      INSERT INTO expenses (
        amount,
        description,
        expense_date,
        category_id,
        suggested_category_id
      )

      SELECT ?, ?, ?, id, ?
      FROM categories
      WHERE id = ?
    `, [
      amount,
      form.description,
      form.expenseDate,
      form.suggestedCategoryId ?? null,
      form.categoryId,
    ]);

    if (result.affectedRows === 0) {
      await showExpenseForm(res, form, 'Вибери доступну категорію зі списку.');
      return;
    }

    res.redirect(303, '/finances#history');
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

    res.redirect(303, '/finances' + res.locals.historyQuery + '#history');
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