USE finance_assistant;

CREATE TABLE IF NOT EXISTS expenses (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    amount DECIMAL(12, 2) NOT NULL,
    description VARCHAR(255) NOT NULL,
    expense_date DATE NOT NULL,
    category_id INT UNSIGNED NOT NULL,
    suggested_category_id INT UNSIGNED DEFAULT NULL,

    CONSTRAINT chk_expenses_amount
        CHECK (amount > 0),

    CONSTRAINT fk_expenses_category
        FOREIGN KEY (category_id)
        REFERENCES categories(id),

    CONSTRAINT fk_expenses_suggested_category
        FOREIGN KEY (suggested_category_id)
        REFERENCES categories(id)
);

SHOW CREATE TABLE expenses;