// Exact rational arithmetic for the transfer-consignment ruler.
// Every gauge, pull projection and accumulated slide is a fraction so that
// shift saves and reopenings can be replayed without floating-point drift.

const BASE = 10n;

function abs(value) {
  return value < 0n ? -value : value;
}

function gcd(a, b) {
  a = abs(a);
  b = abs(b);
  while (b) {
    [a, b] = [b, a % b];
  }
  return a || 1n;
}

export function frac(num = 0n, den = 1n) {
  return new Frac(BigInt(num), BigInt(den));
}

export class Frac {
  constructor(num, den = 1n) {
    if (den === 0n) throw new RangeError('A ruler fraction cannot divide by zero.');
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const common = gcd(num, den);
    this.num = num / common;
    this.den = den / common;
    Object.freeze(this);
  }

  static of(value) {
    if (value instanceof Frac) return value;
    if (typeof value === 'number' && Number.isFinite(value)) {
      const sign = value < 0 ? -1n : 1n;
      const text = Math.abs(value).toString();
      const [whole, decimal = ''] = text.split('.');
      const den = BASE ** BigInt(decimal.length);
      const num = (BigInt(whole) * den + BigInt(decimal || '0')) * sign;
      return new Frac(num, den);
    }
    if (typeof value === 'bigint') return new Frac(value);
    throw new RangeError('Cannot build a ruler fraction from that value.');
  }

  add(other) {
    other = Frac.of(other);
    return new Frac(this.num * other.den + other.num * this.den, this.den * other.den);
  }

  sub(other) {
    return this.add(Frac.of(other).neg());
  }

  mul(other) {
    other = Frac.of(other);
    return new Frac(this.num * other.num, this.den * other.den);
  }

  div(other) {
    other = Frac.of(other);
    if (other.num === 0n) throw new RangeError('A ruler fraction cannot divide by zero.');
    return new Frac(this.num * other.den, this.den * other.num);
  }

  neg() {
    return new Frac(-this.num, this.den);
  }

  abs() {
    return this.num < 0n ? this.neg() : this;
  }

  inverse() {
    if (this.num === 0n) throw new RangeError('Zero has no inverse fraction.');
    return new Frac(this.den, this.num);
  }

  compare(other) {
    other = Frac.of(other);
    const left = this.num * other.den;
    const right = other.num * this.den;
    return left === right ? 0 : left < right ? -1 : 1;
  }

  equals(other) {
    return this.compare(other) === 0;
  }

  get isZero() {
    return this.num === 0n;
  }

  toNumber() {
    return Number(this.num) / Number(this.den);
  }

  toString() {
    return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`;
  }

  toJSON() {
    return {n: this.num.toString(), d: this.den.toString()};
  }
}

export function fracFromJSON(value) {
  if (value instanceof Frac) return value;
  if (!value || typeof value !== 'object' || !('n' in value) || !('d' in value)) {
    throw new RangeError('A stored ruler position must carry num and den.');
  }
  return new Frac(BigInt(value.n), BigInt(value.d));
}

export function minFrac(...values) {
  return values.reduce((best, value) => (best.compare(value) <= 0 ? best : Frac.of(value)));
}

export function maxFrac(...values) {
  return values.reduce((best, value) => (best.compare(value) >= 0 ? best : Frac.of(value)));
}

export function midpoint(left, right) {
  left = Frac.of(left);
  right = Frac.of(right);
  return left.add(right).div(2n);
}

export function decimal(value, digits = 6) {
  const number = Frac.of(value).toNumber();
  return number.toFixed(digits).replace(/\.?0+$/, '');
}
