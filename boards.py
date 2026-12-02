"""Board profiles. Each one gives the compiler its FQBN and gives Claude the pin facts it needs
to write firmware that compiles and runs the first time. Add a board by adding an entry here
(and enabling its FQBN in the compiler's ALLOWED_FQBNS)."""

BOARDS = {
    "xiao_esp32s3": {
        "name": "Seeed XIAO ESP32-S3",
        "fqbn": "esp32:esp32:XIAO_ESP32S3",
        "facts": (
            "Default I2C is SDA = GPIO5 (D4), SCL = GPIO6 (D5); call Wire.begin(5, 6). "
            "The onboard user LED is GPIO21 and is active LOW. Serial is native USB: call "
            "Serial.begin(115200) and wait up to 3 s for Serial before printing."
        ),
    },
    "esp32s3_devkitc": {
        "name": "Espressif ESP32-S3-DevKitC-1",
        "fqbn": "esp32:esp32:esp32s3",
        "facts": (
            "Default I2C is SDA = GPIO8, SCL = GPIO9; call Wire.begin(8, 9). The onboard LED is an "
            "addressable RGB LED: drive it with rgbLedWrite(RGB_BUILTIN, r, g, b). Serial goes through "
            "the USB-UART port at 115200 baud."
        ),
    },
}

DEFAULT_BOARD = "xiao_esp32s3"

# Keep in sync with LIBRARIES in compiler/Dockerfile.
LIBRARIES = [
    "Adafruit BME280 Library, Adafruit Unified Sensor, Adafruit BusIO",
    "Adafruit NeoPixel",
    "DHT sensor library",
    "Adafruit SSD1306, Adafruit GFX Library",
]


def board(key: str | None) -> dict:
    return BOARDS.get(key or DEFAULT_BOARD, BOARDS[DEFAULT_BOARD])
