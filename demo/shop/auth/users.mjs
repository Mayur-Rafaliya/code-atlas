import { scryptSync, timingSafeEqual } from 'node:crypto';

// demo account: asha@shop.test / let-me-in
const USERS = [{ id: 1, name: 'Asha', email: 'asha@shop.test', salt: 'c0ffee', hash: 'abf272510810247bdfd905371db072f8b1b4f83a162bbc4279248f4a9ac6d3dd' }];

export function findUser(email) {
  return USERS.find(u => u.email === String(email).trim().toLowerCase());
}

export function checkPassword(user, password) {
  const given = scryptSync(String(password), user.salt, 32);
  return timingSafeEqual(given, Buffer.from(user.hash, 'hex'));
}

export function userById(id) {
  return USERS.find(u => u.id === id);
}
