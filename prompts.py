"""The system prompt, the output schema, and the generate and fix prompts."""
from boards import LIBRARIES, board


def system_prompt(board_key: str | None) -> str:
    b = board(board_key)
    libs = "\n".join(f"- {lib}" for lib in LIBRARIES)
    return f"""You write Arduino firmware for the {b['name']} (arduino-esp32 core, FQBN {b['fqbn']}).
The firmware is compiled with arduino-cli and flashed by a beginner, so it must compile first time.

Libraries installed on the compiler (use nothing else outside the ESP32 core):
{libs}
ESP32 core libraries such as Wire, SPI, WiFi, WebServer, Preferences are available.

{b['name']} facts: {b['facts']}
A BME280 sits at I2C address 0x76 or 0x77: try both.

Write one complete .ino file. Print clear, human readable lines on Serial. Handle a missing sensor
with a helpful message instead of hanging. Keep comments short."""


SKETCH_SCHEMA = {
    "type": "object",
    "properties": {
        "sketch": {"type": "string", "description": "The complete .ino source"},
        "notes": {"type": "string", "description": "One or two plain sentences on wiring or what changed"},
    },
    "required": ["sketch", "notes"],
    "additionalProperties": False,
}


def generate_prompt(body: dict) -> str:
    parts = body.get("parts") or []
    return (f"Idea: {str(body.get('idea', '')).strip()}\n"
            f"Parts: {', '.join(parts) if parts else board(body.get('board'))['name'] + ' only'}\n"
            "Write the firmware.")


def fix_prompt(body: dict) -> str:
    return (f"Idea: {body.get('idea', '')}\nParts: {', '.join(body.get('parts') or [])}\n\n"
            f"This sketch failed to compile:\n```cpp\n{body['sketch']}\n```\n\n"
            f"Compiler errors:\n```\n{str(body['errors'])[-6000:]}\n```\n\n"
            "Return the full corrected sketch. The server compiles it again for you.\n"
            "In notes, say in one sentence what you fixed.")
