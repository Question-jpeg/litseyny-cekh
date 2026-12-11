import assert from 'node:assert/strict';
import test from 'node:test';
import {
  charge, creditOrder, demolitionRefund, fresh, goods, kinds, maxSaveBytes,
  parseSave, saveWithinLimit, serializeSave, yardExpansionCost,
} from '../app/src/rules.js';

test('стартовая фабрика готова к первому заказу', () => {
  const state = fresh();
  assert.equal(state.cash, 460);
  assert.equal(state.w, 10);
  assert.equal(state.h, 8);
  assert.equal(state.tiles['0,0'].kind, 'iron');
  assert.equal(state.tiles['0,7'].kind, 'copper');
  assert.equal(state.tiles['9,0'].kind, 'ship');
  assert.equal(state.tiles['9,7'].kind, 'ship');
  assert.equal(state.orderProgress.plate, 0);
  assert.equal(goods.plate[1], 9);
  assert.equal(kinds.press.cost, 55);
});

test('оплата отклоняется и не меняет переданную кассу', () => {
  assert.deepEqual(charge(20, 35), { ok: false, cash: 20, shortfall: 15 });
  assert.deepEqual(charge(35, 35), { ok: true, cash: 0, shortfall: 0 });
  assert.equal(charge(0, 0).ok, true);
  let cash = fresh().cash;
  for (let placed = 0; placed < 4; placed++) {
    const payment = charge(cash, kinds.assembly.cost);
    assert.equal(payment.ok, true);
    cash = payment.cash;
  }
  assert.equal(cash, 80);
  assert.equal(charge(cash, kinds.assembly.cost).ok, false);
});

test('расширение площадки стоит ширину на 15 и не проходит без денег', () => {
  const state = fresh();
  assert.equal(yardExpansionCost(state.w), 150);
  assert.equal(charge(state.cash, yardExpansionCost(state.w)).ok, true);
  state.cash = 100;
  const payment = charge(state.cash, yardExpansionCost(state.w));
  assert.equal(payment.ok, false);
  assert.equal(state.w, 10);
  assert.equal(state.cash, 100);
});

test('возврат за демонтаж — 60 процентов цены, округление вниз', () => {
  assert.equal(demolitionRefund('belt'), 3);
  assert.equal(demolitionRefund('belt'), Math.floor(kinds.belt.cost * 0.6));
  assert.equal(demolitionRefund('assembly'), 57);
  assert.throws(() => demolitionRefund('ghost'), /refund/);
});

test('заказ чужого этапа не засчитывается', () => {
  const state = fresh();
  assert.equal(creditOrder(state, 'motor'), '');
  assert.equal(creditOrder(state, 'steel'), '');
  assert.equal(creditOrder(state, 'ore'), '');
  assert.equal(state.orderProgress.motor, 0);
  assert.equal(state.orderProgress.steel, 0);
  assert.equal(state.cash, 460);
  assert.equal(state.cycles, 0);
});

test('бонус этапа начисляется один раз и открывает следующий этап', () => {
  const state = fresh();
  let message = '';
  for (let shipped = 0; shipped < 8; shipped++) message = creditOrder(state, 'plate');
  assert.match(message, /Заказ выполнен/);
  assert.match(message, /\+85/);
  assert.doesNotMatch(message, /Открыт этап/);
  assert.equal(state.orderProgress.plate, 8);
  assert.equal(state.cash, 545);
  assert.equal(creditOrder(state, 'plate'), '');
  assert.equal(state.orderProgress.plate, 8);
  assert.equal(state.cash, 545);
  for (let shipped = 0; shipped < 7; shipped++) assert.equal(creditOrder(state, 'coil'), '');
  message = creditOrder(state, 'coil');
  assert.match(message, /\+90/);
  assert.match(message, /Базовые компоненты/);
  assert.equal(state.cash, 635);
  assert.equal(creditOrder(state, 'motor'), '');
  assert.equal(state.orderProgress.motor, 0);
  assert.equal(creditOrder(state, 'steel'), '');
  assert.equal(state.orderProgress.steel, 1);
});

test('сохранение читается только если поле и заказы согласованы', () => {
  const state = fresh();
  creditOrder(state, 'plate');
  const loaded = parseSave(serializeSave(state));
  assert.equal(loaded.cash, state.cash);
  assert.equal(loaded.orderProgress.plate, 1);
  assert.equal(loaded.tiles['0,0'].kind, 'iron');
  assert.equal(loaded.recipeVersion, 2);
  assert.equal(Object.hasOwn(loaded, 'order'), false);

  const legacy = fresh();
  delete legacy.orderProgress;
  legacy.order = 'plate';
  legacy.count = 2;
  assert.equal(parseSave(JSON.stringify(legacy)).orderProgress.plate, 2);

  assert.throws(() => parseSave('не json'), SyntaxError);
  const broken = fresh();
  broken.w = 11;
  assert.throws(() => parseSave(JSON.stringify(broken)), /save/);
  const ghost = fresh();
  ghost.tiles['1,1'] = { kind: 'ghost', dir: 0, recipe: 'motor', buffer: {}, item: null };
  assert.throws(() => parseSave(JSON.stringify(ghost)), /tile/);
  const orders = fresh();
  orders.orderProgress.plate = 9;
  assert.throws(() => parseSave(JSON.stringify(orders)), /orders/);
  assert.equal(saveWithinLimit(maxSaveBytes), true);
  assert.equal(saveWithinLimit(maxSaveBytes + 1), false);
});
