/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/**/*.test.ts"],
  moduleNameMapper: {
    "^@/config/appConfig$": "<rootDir>/tests/mocks/appConfigMock.cjs",
    "^@/(.*)$": "<rootDir>/src/$1",
    "^\\./aiEngine\\.worker\\?worker&url$": "<rootDir>/tests/mocks/workerUrlMock.ts",
    "^\\./engineWorker$": "<rootDir>/tests/mocks/workerMock.ts",
  },
  transform: {
    "^.+\\.vue$": "<rootDir>/tests/mocks/vueTransformer.cjs",
    "^.+/src/config/appConfig\\.ts$": "<rootDir>/tests/mocks/appConfigTransformer.cjs",
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: {
          module: "CommonJS",
          target: "ES2022",
          esModuleInterop: true,
          isolatedModules: true,
        },
      },
    ],
  },
};
