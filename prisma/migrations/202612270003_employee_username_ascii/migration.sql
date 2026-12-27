BEGIN;
-- Сохраняем существующие учетные записи (3–5 символов) и разрешаем
-- все печатные ASCII-символы, кроме пробела. Новый логин: 6–64 в приложении.
ALTER TABLE "Employee" DROP CONSTRAINT "employee_username_format";
ALTER TABLE "Employee" ADD CONSTRAINT "employee_username_format"
  CHECK (char_length("username") BETWEEN 3 AND 64 AND ("username" COLLATE "C") !~ '[^!-~]');
COMMIT;
