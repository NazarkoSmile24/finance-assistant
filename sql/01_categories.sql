CREATE DATABASE IF NOT EXISTS finance_assistant
  CHARACTER SET utf8mb4;

USE finance_assistant;

CREATE TABLE IF NOT EXISTS categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE
);

INSERT INTO categories (name)
VALUES
  ('Продукти'),
  ('Кафе та ресторани'),
  ('Транспорт'),
  ('Житло й комунальні послуги'),
  ('Здоров’я'),
  ('Навчання'),
  ('Розваги'),
  ('Інше')
ON DUPLICATE KEY UPDATE name = categories.name;

SELECT id, name
FROM categories
ORDER BY id;