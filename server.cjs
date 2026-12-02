const express = require('express');

const app = express();
const port = 3000;

// Сторінка, яку побачить користувач за адресою localhost:3000
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="uk">
      <head>
        <meta charset="UTF-8">
        <title>Фінансовий помічник</title>
      </head>
      <body>
        <h1>Персональний фінансовий помічник</h1>
        <h2>Історія витрат</h2>
        <p>Поки що витрат немає.</p>
      </body>
    </html>
  `);
});

app.listen(port, '127.0.0.1', () => {
  console.log(`Фінансовий помічник запущено: http://localhost:${port}`);
});