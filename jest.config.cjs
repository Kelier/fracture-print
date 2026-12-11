module.exports = {
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.ts"],
  transform: {"^.+\\.ts$": ["ts-jest", {tsconfig: {target: "ES2020", module: "CommonJS", strict: true, types: ["jest"]}}]}
};
