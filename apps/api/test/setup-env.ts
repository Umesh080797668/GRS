// Defaults so specs that boot modules do not need a real .env. Real values win.
process.env.JWT_ACCESS_SECRET ||= 'test-only-jwt-secret-not-for-production-0123456789';
process.env.PASSWORD_BREACH_CHECK ||= 'off';
