module.exports = {
    testEnvironment: "node",
    testMatch: ["<rootDir>/src/**/?(*.)+(spec|test).ts"],
    transform: {
        "^.+\\.ts$": [
            "@swc/jest",
            {
                jsc: { parser: { syntax: "typescript" }, target: "es2020" },
                module: { type: "commonjs" },
            },
        ],
    },
};
