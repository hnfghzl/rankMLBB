const crypto = require('crypto');

module.exports = (token) => {
  const expected = process.env.CONTROL_TOKEN;
  if (!expected) return !process.env.VERCEL;
  if (process.env.VERCEL && expected.length < 32) return false;
  if (typeof token !== 'string') return false;

  const expectedBytes = Buffer.from(expected);
  const tokenBytes = Buffer.from(token);
  return expectedBytes.length === tokenBytes.length &&
    crypto.timingSafeEqual(expectedBytes, tokenBytes);
};
