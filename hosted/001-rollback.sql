BEGIN;
DROP FUNCTION public.brs_booking_api(text,jsonb);
DROP TABLE brs_booking.intake, brs_booking.outbox, brs_booking.records;
DROP SCHEMA brs_booking;
COMMIT;
