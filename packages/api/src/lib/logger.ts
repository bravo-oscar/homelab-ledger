export const loggerConfig = {
  redact: {
    paths: [
      '*.tokenSecret',
      '*.password',
      '*.authorization',
      '*.PVE_API_TOKEN_SECRET',
      '*.PBS_API_TOKEN_SECRET',
      'req.headers.authorization',
      'req.headers.cookie',
      'headers.authorization',
      'headers.cookie'
    ],
    censor: '[redacted]'
  }
};
