/**
 * Extends the functionality of {@link Object.assign} with the
 * ability to merge arbitrary-depth objects.
 *
 * For each key in `src` with path `k` (recursively)
 * performs an `Object.assign(dst['k'], src['k'])` with a slight change from the
 * typical handling of `undefined` for `dst['k']`:
 * instead of raising an error, `dst['k']` is auto-initialized to `{}` and
 * effectively merged with `src['k']`
 *
 * Additionally, dissimilar types will not clobber. Example:
 *
 * ```
 * const config_0 = { foo: { bar: 'bar' }, bar: 'foo' };
 * const config_1 = { foo: 'foo', bar: 'bar' };
 * const result = assignWithDepth(config_0, config_1);
 * console.log(result);
 * //-> result: { foo: { bar: 'bar' }, bar: 'bar' }
 * ```
 *
 * Traditional {@link Object.assign} would have clobbered `foo` in `config_0` with `foo` in `config_1`.
 * If `src` is a destructured array of objects and `dst` is not an array,
 * `assignWithDepth` will apply each element of `src` to `dst` in order.
 *
 * @param dst - The destination of the merge
 * @param src - The source object(s) to merge into destination
 * @param config -
 * * depth: depth to traverse within src and dst for merging
 */
const UNSAFE_SHALLOW_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ASSIGN_STACK_DEPTH = 64;

const assignWithDepthInternal = (
  dst: unknown,
  src: unknown,
  depth: number,
  visited: WeakSet<object>,
  stackDepth = 0
): unknown => {
  if (stackDepth > MAX_ASSIGN_STACK_DEPTH) {
    return dst;
  }
  if (Array.isArray(src) && !Array.isArray(dst)) {
    if (visited.has(src)) {
      return dst;
    }
    visited.add(src);
    try {
      src.forEach((s) => assignWithDepthInternal(dst, s, depth, visited, stackDepth + 1));
    } finally {
      visited.delete(src);
    }
    return dst;
  } else if (Array.isArray(src) && Array.isArray(dst)) {
    src.forEach((s) => {
      if (!dst.includes(s)) {
        dst.push(s);
      }
    });
    return dst;
  }
  if (dst === undefined || dst === null || depth <= 0) {
    if (dst !== undefined && dst !== null && typeof dst === 'object' && typeof src === 'object') {
      if (src === null) {
        return dst;
      }
      const dstWithKeys = dst as Record<string, unknown>;
      for (const [key, srcValue] of Object.entries(src)) {
        if (UNSAFE_SHALLOW_KEYS.has(key)) {
          continue;
        }
        if (Object.hasOwn(dst, key)) {
          dstWithKeys[key] = srcValue;
        } else {
          Object.defineProperty(dst, key, {
            value: srcValue,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
      }
      return dst;
    } else {
      return src;
    }
  }
  if (src !== undefined && src !== null && typeof dst === 'object' && typeof src === 'object') {
    if (visited.has(src)) {
      return dst;
    }
    visited.add(src);
    try {
      const dstWithKeys = dst as typeof dst & Record<string, unknown>;
      Object.entries(src).forEach(([key, srcValue]) => {
        // Block `constructor` and `prototype` at all depths. Note: `__proto__` at `depth > 0`
        // is defined as an own data property via `Object.defineProperty` (never invoking the
        // `Object.prototype.__proto__` setter) to preserve existing `utils.spec.ts` compatibility
        // (`expect(result).to.deep.equal({ ['__proto__']: { polluted: 'yes' } })`), while still
        // guarding against mutating `Object.prototype` or invoking any own accessor descriptor.
        const protoDescriptor =
          key === '__proto__' ? Object.getOwnPropertyDescriptor(dst, '__proto__') : undefined;
        if (
          key === 'constructor' ||
          key === 'prototype' ||
          (key === '__proto__' &&
            (dst === Object.prototype ||
              (protoDescriptor !== undefined &&
                ('set' in protoDescriptor || 'get' in protoDescriptor))))
        ) {
          return;
        }
        if (typeof srcValue === 'object') {
          if (srcValue === null) {
            return;
          }
          if (!Object.hasOwn(dst, key)) {
            Object.defineProperty(dst, key, {
              value: undefined,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          }
          if (dstWithKeys[key] === undefined) {
            dstWithKeys[key] = Array.isArray(srcValue) ? [] : {};
          }
          if (typeof dstWithKeys[key] === 'object') {
            dstWithKeys[key] = assignWithDepthInternal(
              dstWithKeys[key],
              srcValue,
              depth - 1,
              visited,
              stackDepth + 1
            );
          }
        } else if (typeof dstWithKeys[key] !== 'object') {
          if (Object.hasOwn(dst, key)) {
            dstWithKeys[key] = srcValue;
          } else {
            Object.defineProperty(dst, key, {
              value: srcValue,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          }
        }
      });
    } finally {
      visited.delete(src);
    }
  }
  return dst;
};

const assignWithDepth = (
  dst: unknown,
  src: unknown,
  { depth = 2 }: { depth?: number } = {}
): // eslint-disable-next-line @typescript-eslint/no-explicit-any
any => {
  return assignWithDepthInternal(dst, src, depth, new WeakSet<object>());
};

export default assignWithDepth;
