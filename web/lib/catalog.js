// The parts firmloop can pick from. Every price and link was read from the vendor's own product
// page on CHECKED. Sizes are in millimetres; where a vendor page gives no size, the size is a
// measured-from-datasheet approximation and is marked `approx: true`.
//
// mount says where a part lives in the enclosure:
//   floor     sits on the floor of the base
//   lid       hangs under the lid and looks out through a window or hole
//   wall      stands against the front wall and looks out through it
//   external  lives outside the box, with a cable through the right wall
//   none      no 3D model (cables, screws)
// signals are the pins Claude must assign. I2C parts share SDA and SCL.
// driver tells Claude how to talk to the part with only the libraries on the compiler.

export const CHECKED = "2026-12-07";

// Enclosure colours Claude may pick, as PLA colours you can buy.
export const COLORS = { white: "#f4f4f2", black: "#2a2a2a", sand: "#e9dcc4", sage: "#c9d6c3", sky: "#c7d9ea", coral: "#f0b9a8" };

export const LIBRARIES = [
  "Adafruit BME280 Library, Adafruit Unified Sensor, Adafruit BusIO",
  "Adafruit NeoPixel",
  "DHT sensor library",
  "Adafruit SSD1306, Adafruit GFX Library",
];

// XIAO pin labels by GPIO. ADC1 covers GPIO1-9, so every labelled pin except D6/D7 reads analog.
const XIAO_PINS = { 1: "D0", 2: "D1", 3: "D2", 4: "D3", 5: "D4", 6: "D5", 43: "D6", 44: "D7", 7: "D8", 8: "D9", 9: "D10" };

export const BOARDS = {
  xiao_esp32s3: {
    name: "Seeed XIAO ESP32-S3",
    fqbn: "esp32:esp32:XIAO_ESP32S3",
    pins: XIAO_PINS,
    adc: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    i2c: { SDA: 5, SCL: 6 },
    facts:
      "Default I2C is SDA = GPIO5 (D4), SCL = GPIO6 (D5); call Wire.begin(5, 6). The onboard user LED is " +
      "GPIO21 and is active LOW. Serial is native USB: call Serial.begin(115200) and wait up to 3 s for " +
      "Serial before printing. Use GPIO numbers in code, not D labels.",
  },
};

export const PARTS = {
  // ---------- microcontrollers ----------
  xiao_esp32s3: {
    name: "Seeed Studio XIAO ESP32S3", category: "Microcontroller", board: "xiao_esp32s3",
    spec: "ESP32-S3, 8 MB flash, 8 MB PSRAM, Wi-Fi + BLE 5, USB-C, LiPo charger on board",
    vendor: "Seeed Studio", url: "https://www.seeedstudio.com/XIAO-ESP32S3-p-5627.html", sku: "113991114",
    price: 7.49, stock: true,
    geo: { mount: "floor", size: [21, 17.8, 3.6], color: "#2b2b2b", top: "#c9ccd1", usb: true, lift: 3 },
  },
  xiao_esp32s3_sense: {
    name: "Seeed Studio XIAO ESP32S3 Sense", category: "Microcontroller", board: "xiao_esp32s3",
    spec: "XIAO ESP32S3 with OV2640 camera, digital microphone and microSD slot",
    vendor: "Seeed Studio", url: "https://www.seeedstudio.com/XIAO-ESP32S3-Sense-p-5639.html", sku: "113991115",
    price: 18.9, stock: true,
    driver: "Camera: esp_camera.h with the XIAO ESP32S3 Sense camera pin map (PWDN -1, RESET -1, XCLK 10, SIOD 40, SIOC 39, Y9 48, Y8 11, Y7 12, Y6 14, Y5 16, Y4 18, Y3 17, Y2 15, VSYNC 38, HREF 47, PCLK 13). PSRAM is on. The PDM microphone is on GPIO42 (clock) and GPIO41 (data) through ESP_I2S. microSD chip select is GPIO21.",
    geo: { mount: "floor", size: [21, 17.8, 8.5], color: "#2b2b2b", top: "#c9ccd1", usb: true, lift: 3, camera: true },
  },

  // ---------- displays ----------
  oled_096: {
    name: "Monochrome 0.96\" 128x64 OLED (SSD1306, STEMMA QT)", category: "Display",
    spec: "128x64 pixels, I2C address 0x3D (0x3C with the jumper), 3-5 V",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/326", sku: "326", price: 17.5, stock: true,
    signals: ["SDA", "SCL"], bus: "i2c", stemma: true,
    driver: "Adafruit_SSD1306 display(128, 64, &Wire, -1); display.begin(SSD1306_SWITCHCAPVCC, addr); try 0x3D, then 0x3C.",
    geo: { mount: "lid", size: [29.2, 26.7, 6.2], color: "#1c1c1c", glass: [26.6, 19], cut: [{ rect: [24, 14], at: [0, 1] }] },
  },
  oled_091: {
    name: "Monochrome 0.91\" 128x32 OLED (SSD1306, STEMMA QT)", category: "Display",
    spec: "128x32 pixels, I2C address 0x3C, 3-5 V",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/4440", sku: "4440", price: 12.5, stock: true,
    signals: ["SDA", "SCL"], bus: "i2c", stemma: true,
    driver: "Adafruit_SSD1306 display(128, 32, &Wire, -1); display.begin(SSD1306_SWITCHCAPVCC, 0x3C).",
    geo: { mount: "lid", size: [35, 20, 4], color: "#1c1c1c", glass: [30, 9], cut: [{ rect: [26, 8], at: [0, 0] }] },
  },

  // ---------- sensors ----------
  bme280: {
    name: "BME280 temperature, humidity and pressure sensor", category: "Sensor",
    spec: "±1 °C, ±3 % RH, ±1 hPa, I2C address 0x77 (0x76 with the jumper)",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/2652", sku: "2652", price: 14.95, stock: true,
    signals: ["SDA", "SCL"], bus: "i2c", stemma: true,
    driver: "Adafruit_BME280 bme; bme.begin(0x77, &Wire); if it fails try 0x76.",
    geo: { mount: "floor", size: [25.2, 18, 4.6], color: "#1d2b57", lift: 2, vent: true },
  },
  pir: {
    name: "PIR motion sensor", category: "Sensor",
    spec: "Detects people up to about 7 m, 3.3 V-friendly digital output, adjustable delay",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/189", sku: "189", price: 9.95, stock: true,
    signals: ["OUT"],
    driver: "digitalRead(OUT) is HIGH while motion is seen. Give it 30 s to settle after power-up.",
    geo: { mount: "lid", size: [32.34, 24.03, 12], color: "#1f6b3a", dome: 11.5, cut: [{ circle: 11.8, at: [0, 0] }] },
  },
  soil_capacitive: {
    name: "Capacitive soil moisture sensor", category: "Sensor",
    spec: "Analog output, corrosion resistant, 3.3-5.5 V, cable included",
    vendor: "DFRobot", url: "https://www.dfrobot.com/product-1385.html", sku: "SEN0193", price: 5.9, stock: true,
    signals: ["AOUT"], analog: true,
    driver: "analogRead(AOUT) on a 12-bit ADC: higher means drier. Map with dry and wet calibration constants near the top of the sketch.",
    geo: { mount: "external", size: [23, 98, 1.6], color: "#141414" },
  },
  light_alspt19: {
    name: "ALS-PT19 analog light sensor", category: "Sensor",
    spec: "Phototransistor, matches human eye response, analog output",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/2748", sku: "2748", price: 2.5, stock: true,
    signals: ["OUT"], analog: true,
    driver: "analogRead(OUT): higher means brighter.",
    geo: { mount: "lid", size: [7.8, 10.6, 2.4], color: "#1d2b57", cut: [{ circle: 1.8, at: [0, 0] }] },
  },
  ultrasonic: {
    name: "Ultrasonic distance sensor, 3 V or 5 V (HC-SR04 compatible)", category: "Sensor",
    spec: "2-450 cm range, works at 3.3 V logic",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/4007", sku: "4007", price: 3.95, stock: true,
    signals: ["TRIG", "ECHO"],
    driver: "10 µs HIGH pulse on TRIG, then pulseIn(ECHO, HIGH, 30000); distance in cm = microseconds / 58.",
    geo: { mount: "wall", size: [45, 3, 20], color: "#1f4fa8", approx: true, eyes: { r: 8, spacing: 26, depth: 12 } },
  },
  mic_i2s: {
    name: "I2S MEMS microphone (SPH0645)", category: "Sensor",
    spec: "Digital I2S output, 50 Hz-15 kHz",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/3421", sku: "3421", price: 6.95, stock: true,
    signals: ["BCLK", "LRCL", "DOUT"],
    driver: "ESP_I2S.h: I2SClass i2s; i2s.setPins(BCLK, LRCL, -1, DOUT); i2s.begin(I2S_MODE_STD, 16000, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO). Samples are 18-bit, left-aligned in 32 bits.",
    geo: { mount: "wall", size: [16.7, 1.8, 12.7], color: "#1d2b57", grille: { w: 6, h: 6, r: 0.8 } },
  },
  mpu6050: {
    name: "MPU-6050 accelerometer and gyroscope (STEMMA QT)", category: "Sensor",
    spec: "6 degrees of freedom, I2C address 0x68",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/3886", sku: "3886", price: 12.95, stock: false,
    signals: ["SDA", "SCL"], bus: "i2c", stemma: true,
    driver: "No library: use Wire. Write 0x00 to register 0x6B to wake it, then read 14 bytes from 0x3B (accel X/Y/Z, temp, gyro X/Y/Z, big-endian int16). ±2 g = 16384 counts per g.",
    geo: { mount: "floor", size: [26, 17.8, 4.6], color: "#1d2b57", lift: 2 },
  },
  reed_switch: {
    name: "Magnetic contact switch (door sensor)", category: "Sensor",
    spec: "Closes when the magnet is within 15 mm, 29 cm cable",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/375", sku: "375", price: 3.95, stock: false,
    signals: ["IN"],
    driver: "pinMode(IN, INPUT_PULLUP); LOW means the magnet is near (door closed).",
    geo: { mount: "external", size: [29, 15.2, 9], color: "#f2f2f2" },
  },

  // ---------- outputs ----------
  neopixel_ring12: {
    name: "NeoPixel Ring, 12 RGB LEDs", category: "Light",
    spec: "WS2812B, 36.8 mm across, about 0.7 A at full white",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/1643", sku: "1643", price: 8.95, stock: true,
    signals: ["DIN"],
    driver: "Adafruit_NeoPixel ring(12, DIN, NEO_GRB + NEO_KHZ800); keep brightness at 40 or below on USB power.",
    geo: { mount: "lid", size: [36.8, 36.8, 3.2], color: "#141414", ring: { od: 36.8, id: 23.3, leds: 12 } },
  },
  neopixel_stick8: {
    name: "NeoPixel Stick, 8 RGB LEDs", category: "Light",
    spec: "WS2812B, 51 x 10 mm",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/1426", sku: "1426", price: 5.95, stock: false,
    signals: ["DIN"],
    driver: "Adafruit_NeoPixel stick(8, DIN, NEO_GRB + NEO_KHZ800).",
    geo: { mount: "lid", size: [51.1, 10.22, 3.19], color: "#141414", strip: { leds: 8, pitch: 6.2 } },
  },
  buzzer: {
    name: "Piezo buzzer (PS1240)", category: "Sound",
    spec: "3-30 V, drive with a square wave",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/160", sku: "160", price: 1.5, stock: true,
    signals: ["PWM"],
    driver: "tone(PWM, frequency, ms) and noTone(PWM).",
    geo: { mount: "lid", size: [11.9, 11.9, 6.53], color: "#141414", round: true, cut: [{ holes: { r: 0.9, n: 3, pitch: 2.6 }, at: [0, 0] }] },
  },
  relay: {
    name: "Mini relay, non-latching (STEMMA JST PH)", category: "Switch",
    spec: "3 V logic, switches up to 250 V AC / DC; mains wiring needs a qualified person",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/4409", sku: "4409", price: 6.95, stock: true,
    signals: ["SIG"],
    driver: "digitalWrite(SIG, HIGH) closes the relay (NO contact). Do not toggle faster than once a second.",
    geo: { mount: "floor", size: [34.3, 21.6, 11.3], color: "#1d2b57", lift: 2, cable: true },
  },
  servo: {
    name: "Micro servo SG92R", category: "Motion",
    spec: "180°, 1.6 kg·cm, 3-6 V, 19 cm wire",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/4326", sku: "4326", price: 5.95, stock: true,
    signals: ["PWM"],
    driver: "No servo library: ledcAttach(PWM, 50, 14); a pulse of 500-2500 µs maps to 0-180°, duty = us * 16383 / 20000; ledcWrite(PWM, duty). Power it from 5 V (USB), not from a GPIO.",
    geo: { mount: "external", size: [23, 11, 29], color: "#2f5fb3" },
  },
  amp_i2s: {
    name: "MAX98357A I2S class-D amplifier", category: "Sound",
    spec: "3.2 W into 4 Ω, mono, I2S input",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/3006", sku: "3006", price: 5.95, stock: true,
    signals: ["BCLK", "LRC", "DIN"],
    driver: "ESP_I2S.h: I2SClass i2s; i2s.setPins(BCLK, LRC, DIN); i2s.begin(I2S_MODE_STD, 16000, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO); write 16-bit samples you compute (sine or square tones).",
    geo: { mount: "floor", size: [19.4, 17.8, 3], color: "#1d2b57", lift: 2 },
  },
  speaker: {
    name: "Mini oval speaker, 8 Ω 1 W", category: "Sound",
    spec: "30 x 20 mm, PicoBlade connector; pairs with the MAX98357A",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/3923", sku: "3923", price: 1.95, stock: true,
    geo: { mount: "wall", size: [30, 5, 20], color: "#141414", grille: { w: 22, h: 12, r: 1.1 } },
  },

  // ---------- inputs ----------
  button_12mm: {
    name: "Tactile button 12 mm (pack of 10)", category: "Input",
    spec: "Momentary, 12 x 12 mm, through-hole",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/1119", sku: "1119", price: 2.5, stock: true, pack: 10,
    signals: ["IN"],
    driver: "pinMode(IN, INPUT_PULLUP); LOW means pressed. Debounce for 30 ms.",
    geo: { mount: "lid", size: [12, 12, 6], color: "#141414", cap: 3.4, cut: [{ circle: 3.8, at: [0, 0] }] },
  },
  rotary_encoder: {
    name: "Rotary encoder with push button and knob", category: "Input",
    spec: "24 detents per turn, 6 mm D-shaft, panel mount",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/377", sku: "377", price: 4.5, stock: true,
    signals: ["A", "B", "SW"],
    driver: "INPUT_PULLUP on A, B and SW; read the quadrature on a CHANGE interrupt of A; SW LOW means pressed.",
    geo: { mount: "lid", size: [13.5, 12.5, 6.5], color: "#3a3a3a", approx: true, knob: { r: 7.5, h: 11 }, cut: [{ circle: 3.7, at: [0, 0] }] },
  },
  potentiometer: {
    name: "Panel mount 10K potentiometer", category: "Input",
    spec: "Linear, 300° travel, 16 mm body",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/562", sku: "562", price: 0.95, stock: true,
    signals: ["WIPER"], analog: true,
    driver: "analogRead(WIPER) from 0 to 4095.",
    geo: { mount: "lid", size: [16, 16, 9], color: "#5a5a5a", approx: true, round: true, knob: { r: 7, h: 12 }, cut: [{ circle: 3.7, at: [0, 0] }] },
  },

  // ---------- power ----------
  lipo_2000: {
    name: "LiPo battery 3.7 V 2000 mAh", category: "Power",
    spec: "JST-PH; solder to the XIAO's BAT+ and BAT- pads, it charges over USB-C",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/2011", sku: "2011", price: 12.5, stock: true,
    driver: "Battery voltage is not wired to a pin by default; do not read it unless the plan wires a divider.",
    geo: { mount: "floor", size: [60, 36, 7.6], color: "#b9bcc2", approx: true, lift: 0.5 },
  },

  // ---------- wiring and hardware (added by firmloop, not by Claude) ----------
  usb_c_cable: {
    name: "USB-A to USB-C cable, 1 ft", category: "Wiring", spec: "Power and data",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/4473", sku: "4473", price: 3.95, stock: true,
    geo: { mount: "none" },
  },
  stemma_qt_cable: {
    name: "STEMMA QT / Qwiic cable, 50 mm", category: "Wiring", spec: "JST SH 4-pin both ends, chains I2C parts",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/4399", sku: "4399", price: 0.95, stock: true,
    geo: { mount: "none" },
  },
  jumper_wires: {
    name: "Female/female jumper wires, 20 x 150 mm", category: "Wiring", spec: "28 AWG",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/1950", sku: "1950", price: 1.95, stock: true,
    geo: { mount: "none" },
  },
  m2_5_hardware: {
    name: "M2.5 nylon screw and standoff kit", category: "Hardware", spec: "Closes the lid: 4 screws",
    vendor: "Adafruit", url: "https://www.adafruit.com/product/3299", sku: "3299", price: 16.95, stock: false,
    geo: { mount: "none" },
  },
};

// Parts Claude may choose. Wiring and hardware rows are added by firmloop itself.
export const SELECTABLE = Object.keys(PARTS).filter((k) => !["Wiring", "Hardware"].includes(PARTS[k].category));
export const MCUS = SELECTABLE.filter((k) => PARTS[k].category === "Microcontroller");
