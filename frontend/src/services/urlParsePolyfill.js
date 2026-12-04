if (typeof URL !== 'undefined' && typeof URL.parse !== 'function') {
  URL.parse = (value, base) => {
    try {
      return new URL(value, base);
    } catch {
      return null;
    }
  };
}
