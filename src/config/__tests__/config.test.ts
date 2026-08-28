describe('config module', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  function loadFresh() {
    return require('../index');
  }

  it('loads with defaults in development when JWT secrets are set', () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    const { config } = loadFresh();
    expect(config.nodeEnv).toBe('development');
    expect(config.port).toBe(3000);
    expect(config.logLevel).toBe('info');
  });

  it('uses PORT from environment', () => {
    process.env.NODE_ENV = 'development';
    process.env.PORT = '8080';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    const { config } = loadFresh();
    expect(config.port).toBe(8080);
  });

  it('uses log level debug when LOG_LEVEL=debug', () => {
    process.env.NODE_ENV = 'development';
    process.env.LOG_LEVEL = 'debug';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    const { config } = loadFresh();
    expect(config.logLevel).toBe('debug');
  });

  it('throws when JWT_ACCESS_SECRET is too short', () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_ACCESS_SECRET = 'short';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    expect(() => loadFresh()).toThrow(/Configuration validation failed/);
  });

  it('throws when JWT_REFRESH_SECRET is too short', () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'short';
    expect(() => loadFresh()).toThrow(/Configuration validation failed/);
  });

  it('masks sensitive values in maskConfig', () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-real-key';
    const { config, maskConfig } = loadFresh();
    const masked = maskConfig(config);
    expect(masked.jwtAccessSecret).toBe('***');
    expect(masked.jwtRefreshSecret).toBe('***');
    expect(masked.anthropicApiKey).toBe('***');
    expect(masked.nodeEnv).toBe('development');
  });

  it('config object is frozen — cannot be mutated', () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    const { config } = loadFresh();
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('coerces boolean DB_SSL', () => {
    process.env.NODE_ENV = 'development';
    process.env.DB_SSL = 'true';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    const { config } = loadFresh();
    expect(config.dbSsl).toBe(true);
  });

  it('applies correct default log level for development', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.LOG_LEVEL;
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
    const { config } = loadFresh();
    expect(config.logLevel).toBe('info');
  });
});
