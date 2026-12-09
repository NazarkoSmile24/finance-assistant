const button = document.getElementById('suggest-category');
const message = document.getElementById('suggestion-status');
const form = button.form;

const description = form.elements.description;
const category = form.elements.categoryId;
const suggestedId = form.elements.suggestedCategoryId;
const signature = form.elements.suggestionSignature;

let categoryChanged = false;

function showSuggestion() {
  const option = [...category.options].find(
    item => item.value === suggestedId.value
  );

  if (suggestedId.value && option) {
    message.textContent =
      `ШІ пропонує «${option.text.trim()}». Остаточну категорію можна змінити нижче.`;
  }
}

// Відновлюємо повідомлення, якщо сервер повернув форму з помилкою.
showSuggestion();

category.addEventListener('change', () => {
  categoryChanged = true;
});

description.addEventListener('input', () => {
  if (!suggestedId.value) return;

  if (category.value === suggestedId.value) {
    category.value = '';
  }

  suggestedId.value = '';
  signature.value = '';
  message.textContent =
    'Опис змінено. Визнач категорію ще раз або вибери її вручну.';
});

button.addEventListener('click', async () => {
  const text = description.value.trim();

  if (!text) {
    message.textContent = 'Спочатку введи опис витрати.';
    description.focus();
    return;
  }

  button.disabled = true;
  categoryChanged = false;
  message.textContent = 'Визначаємо категорію…';

  try {
    const response = await fetch('/expenses/suggest', {
      method: 'POST',
      body: new URLSearchParams({ description: text }),
    });

    const result = await response.json();

    // Поки модель працює, користувач може змінити опис.
    if (description.value.trim() !== text) {
      message.textContent = 'Опис змінився. Повтори визначення категорії.';
      return;
    }

    if (!response.ok) {
      message.textContent = result.error;
      return;
    }

    suggestedId.value = String(result.categoryId);
    signature.value = result.signature;

    // Зберігаємо ручний вибір, зроблений під час очікування.
    if (!categoryChanged) {
      category.value = suggestedId.value;
    }

    showSuggestion();
  } catch {
    message.textContent =
      'Не вдалося отримати відповідь сервера. Можеш вибрати категорію вручну.';
  } finally {
    button.disabled = false;
  }
});
