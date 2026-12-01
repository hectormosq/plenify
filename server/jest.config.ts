module.exports = {
    preset: 'ts-jest',
    testEnvironment: 'node',
    moduleNameMapper: {
      'jsroot/io': '<rootDir>/node_modules/jsroot/',
      // ESM sources import "./x.js"; resolve those to the .ts files under test.
      '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  };
  