const path = require('node:path');
const { writeFile } = require('node:fs/promises');
const { performance } = require('node:perf_hooks');

const pool = require('../db.cjs');
const { suggestCategory } = require('../categorize.cjs');

// Очікувані категорії визначено до запуску моделі.
// 7 + 7 + 6 + 6 + 6 + 6 + 6 + 6 = 50 описів.
const casesByCategory = {
  'Продукти': [
    'Молоко, яйця і хліб у магазині біля дому',
    'Кілограм яблук на базарі',
    'Пачка гречки та олія для приготування вечері',
    'Заморожені овочі з продуктового магазину',
    'Куряче філе для домашнього обіду',
    'Борошно та дріжджі, щоб спекти хліб удома',
    'Пляшка питної води і банани на касі супермаркету',
  ],

  'Кафе та ресторани': [
    'Замовив піцу з доставкою з піцерії',
    'Бізнес-ланч у закладі біля офісу',
    'Дві порції вареників у їдальні',
    'Бургер і картопля фрі у фастфуді',
    'Оплатив сніданок у бістро',
    'Рамен на виніс із японського ресторану',
    'Десерт і лимонад за столиком у кондитерській',
  ],

  'Транспорт': [
    'Поповнив проїзну картку для метро',
    'Квиток на потяг зі Львова до Києва',
    'Проїзд у міському трамваї',
    'Заправив автомобіль бензином',
    'Оплатив паркування автомобіля на дві години',
    'Квиток на міжміський автобус',
  ],

  'Житло й комунальні послуги': [
    'Оплата оренди квартири за грудень',
    'Оплатив рахунок за електроенергію',
    'Платіж водоканалу за холодну воду',
    'Рахунок за опалення квартири',
    'Оплата газу за показниками лічильника',
    'Щомісячний внесок ОСББ на утримання будинку',
  ],

  'Здоров’я': [
    'Консультація сімейного лікаря',
    'Придбав ліки за рецептом в аптеці',
    'Оплатив аналіз крові в лабораторії',
    'Пломбування зуба у стоматолога',
    'Перевірка зору в офтальмолога',
    'Сеанс реабілітації після травми коліна',
  ],

  'Навчання': [
    'Оплата заняття з репетитором математики',
    'Підручник з історії для підготовки до іспиту',
    'Онлайн-курс із програмування на JavaScript',
    'Оплатив семестр навчання в університеті',
    'Збір за складання іспиту з англійської мови',
    'Робочий зошит для занять на мовних курсах',
  ],

  'Розваги': [
    'Два квитки на вечірній кіносеанс',
    'Придбав гру в Steam',
    'Квиток на концерт улюбленого гурту',
    'Година боулінгу з друзями',
    'Вхідний квиток у парк атракціонів',
    'Місячна підписка на сервіс перегляду фільмів',
  ],

  'Інше': [
    'Замінив блискавку на куртці в ательє',
    'Зробив дублікат ключа від валізи',
    'Надіслав посилку поштою',
    'Купив чохол для телефона',
    'Стрижка в перукарні',
    'Надрукував фотографії на паспорт',
  ],
};

async function main() {
  const cases = Object.entries(casesByCategory).flatMap(
    ([expected, descriptions]) =>
      descriptions.map(description => ({ description, expected }))
  );

  // Якщо в БД інше написання категорії, дізнаємося про це до 50 запитів.
  const [categories] = await pool.query('SELECT name FROM categories');
  const names = new Set(categories.map(category => category.name));

  for (const expected of Object.keys(casesByCategory)) {
    if (!names.has(expected)) {
      throw new Error(`У базі не знайдено категорію «${expected}».`);
    }
  }

  const results = [];

  for (const [index, test] of cases.entries()) {
    const started = performance.now();
    let predicted = null;
    let error = null;

    try {
      const category = await suggestCategory(test.description);
      predicted = category.name;
    } catch (cause) {
      error = cause.cause?.code ?? cause.code ?? cause.message;
    }

    const correct = predicted === test.expected;
    const durationSeconds = Number(
      ((performance.now() - started) / 1000).toFixed(2)
    );

    results.push({
      id: index + 1,
      ...test,
      predicted,
      correct,
      error,
      durationSeconds,
    });

    const status = error ? 'БЕЗ ВІДПОВІДІ' : correct ? 'ПРАВИЛЬНО' : 'ПОМИЛКА';
    console.log(`[${index + 1}/${cases.length}] ${status} — ${test.description}`);

    if (!correct) {
      console.log(`  Очікували: ${test.expected}`);
      console.log(`  Отримали: ${predicted ?? error}`);
    }
  }

  const correct = results.filter(item => item.correct).length;
  const failed = results.filter(item => item.error !== null).length;
  const wrong = results.length - correct - failed;
  const accuracy = Number((correct / results.length * 100).toFixed(1));

  const report = {
    testedAt: new Date().toISOString(),
    model: 'qwen3:4b',
    total: results.length,
    correct,
    wrong,
    failed,
    accuracyPercent: accuracy,
    results,
  };

  const output = path.join(__dirname, 'results.json');
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', 'utf8');

  console.log('\nПІДСУМОК');
  console.log(`Правильно: ${correct} із ${results.length}`);
  console.log(`Помилкова категорія: ${wrong}`);
  console.log(`Без відповіді: ${failed}`);
  console.log(`Точність: ${accuracy}%`);
  console.log(`Звіт: ${output}`);
}

main()
  .catch(error => {
    console.error('Перевірку перервано:', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());