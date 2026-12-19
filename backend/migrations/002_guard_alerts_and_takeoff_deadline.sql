-- Create table for automated fleet-protection guard alerts (TASK-6.7)
CREATE TABLE IF NOT EXISTS live_guard_alerts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    alert_type ENUM('stopped_at_tod', 'takeoff_deadline_expired', 'idle_parked') NOT NULL,
    aircraft_id INT NOT NULL,
    pilot_id INT NULL,
    booking_id INT NULL,
    escalates_at DATETIME NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'TODHold',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    resolved_at DATETIME NULL,
    CONSTRAINT fk_guard_alert_aircraft FOREIGN KEY (aircraft_id) REFERENCES live_aircraft(id),
    CONSTRAINT fk_guard_alert_pilot FOREIGN KEY (pilot_id) REFERENCES pilots(id),
    CONSTRAINT fk_guard_alert_booking FOREIGN KEY (booking_id) REFERENCES live_flight_bookings(id),
    INDEX idx_guard_alert_type_status (alert_type, status),
    INDEX idx_guard_alert_aircraft (aircraft_id)
);

-- Add takeoff_deadline_at to live_flight_bookings for 2-leg takeoff enforcement (TASK-6.7)
ALTER TABLE live_flight_bookings
    ADD COLUMN takeoff_deadline_at DATETIME NULL;
