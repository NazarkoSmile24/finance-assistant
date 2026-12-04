USE finance_assistant;

-- Додаємо тестову витрату, якщо такого запису ще немає.
INSERT INTO expenses (amount, description, expense_date, category_id)
SELECT 185.00, 'Таксі до вокзалу', '2026-12-04', c.id
FROM categories AS c
LEFT JOIN expenses AS e
    ON e.category_id = c.id
    AND e.expense_date = '2026-12-04'
    AND e.description = 'Таксі до вокзалу'
    AND e.amount = 185.00
WHERE c.name = 'Транспорт'
  AND e.id IS NULL;

-- Показуємо історію витрат із назвами категорій.
SELECT
    e.expense_date,
    e.description,
    e.amount,
    c.name AS category,
    e.suggested_category_id
FROM expenses AS e
JOIN categories AS c ON c.id = e.category_id
ORDER BY e.expense_date DESC, e.id DESC;