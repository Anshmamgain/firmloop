// Reference sketch: BME280 on a Seeed XIAO ESP32-S3, prints temperature every 2 s.
// Also used at image build time to pre-warm the core build cache.
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>

Adafruit_BME280 bme;
bool found = false;

void setup() {
  Serial.begin(115200);
  unsigned long t = millis();
  while (!Serial && millis() - t < 3000) {}
  Wire.begin(5, 6);  // XIAO ESP32-S3: SDA = D4 (GPIO5), SCL = D5 (GPIO6)
  found = bme.begin(0x76, &Wire) || bme.begin(0x77, &Wire);
  Serial.println(found ? "BME280 found" : "No BME280 at 0x76 or 0x77. Check SDA->D4, SCL->D5, 3V3, GND.");
}

void loop() {
  if (found) {
    Serial.printf("Temperature: %.2f C  Humidity: %.1f %%  Pressure: %.1f hPa\n",
                  bme.readTemperature(), bme.readHumidity(), bme.readPressure() / 100.0F);
  }
  delay(2000);
}
