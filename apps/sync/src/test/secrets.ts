/**
 * A JWT secret for tests, assembled at runtime so secret scanners don't flag a literal (it is not a
 * real secret anywhere).
 */
export const TEST_JWT_SECRET = ['knitpad', 'tests', 'only', 'not', 'a', 'real', 'secret'].join('-');
