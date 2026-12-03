// Starter programs for each kind of board. ESP32 examples have {{placeholders}} for pins that differ
// between chips, filled in from the board's `pins` by exampleCode().

export const EXAMPLES = {
  arduino: [
    {
      name: 'Blink',
      code: `// Blinks the built-in LED once a second.

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}
`,
    },
    {
      name: 'Hello over serial',
      code: `// Prints a counter every second. Open the Monitor tab at 9600 baud to see it.

int count = 0;

void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  Serial.print("Hello from PocketFlash ");
  Serial.println(count++);
  digitalWrite(LED_BUILTIN, count % 2);
  delay(1000);
}
`,
    },
    {
      name: 'Echo',
      code: `// Sends back whatever you type in the Monitor tab, in upper case.

void setup() {
  Serial.begin(9600);
  Serial.println("Type something and press Send.");
}

void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    Serial.write(toupper(c));
  }
}
`,
    },
    {
      name: 'Fade with PWM',
      code: `// Fades an LED up and down with PWM. Wire an LED and a 220 ohm resistor from pin 9 to GND.

const int LED_PIN = 9; // a pin marked with ~ on the board

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  for (int level = 0; level <= 255; level++) {
    analogWrite(LED_PIN, level);
    delay(4);
  }
  for (int level = 255; level >= 0; level--) {
    analogWrite(LED_PIN, level);
    delay(4);
  }
}
`,
    },
    {
      name: 'Read a potentiometer',
      code: `// Prints the voltage on A0 ten times a second. Connect a potentiometer's
// middle pin to A0 and its outer pins to 5V and GND. Monitor at 9600 baud.

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // 0 to 1023
  float volts = raw * 5.0 / 1023;
  Serial.print(raw);
  Serial.print("  ");
  Serial.print(volts, 2);
  Serial.println(" V");
  delay(100);
}
`,
    },
    {
      name: 'I2C scanner',
      code: `// Lists the addresses of I2C devices on SDA and SCL (A4 and A5 on the Uno and Nano,
// 20 and 21 on the Mega). Monitor at 9600 baud.

#include <Wire.h>

void setup() {
  Serial.begin(9600);
  Wire.begin();
}

void loop() {
  int found = 0;
  Serial.println("Scanning...");
  for (byte address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      Serial.print("Found a device at 0x");
      if (address < 16) Serial.print('0');
      Serial.println(address, HEX);
      found++;
    }
  }
  if (found == 0) Serial.println("No devices found. Check the wiring and pull-up resistors.");
  delay(3000);
}
`,
    },
  ],
  esp32: [
    {
      name: 'Blink',
      code: `// Blinks the board's built-in LED.

const int LED_PIN = {{led}};

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}
`,
    },
    {
      name: 'Hello over serial',
      code: `// Prints a counter every second. Open the Monitor tab at 115200 baud to see it.

const int LED_PIN = {{led}};
int count = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  Serial.printf("Hello from PocketFlash %d\\n", count++);
  digitalWrite(LED_PIN, count % 2);
  delay(1000);
}
`,
    },
    {
      name: 'Fade with PWM',
      code: `// Fades an LED on GPIO {{pwm}} up and down with PWM. If your board's LED isn't on that pin,
// wire an LED and a 220 ohm resistor from GPIO {{pwm}} to GND.

const int LED_PIN = {{pwm}};

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  for (int level = 0; level <= 255; level++) {
    analogWrite(LED_PIN, level);
    delay(4);
  }
  for (int level = 255; level >= 0; level--) {
    analogWrite(LED_PIN, level);
    delay(4);
  }
}
`,
    },
    {
      name: 'Read a potentiometer',
      code: `// Prints the voltage on GPIO {{pot}} ten times a second. Connect a potentiometer's
// middle pin to GPIO {{pot}} and its outer pins to 3V3 and GND. Monitor at 115200 baud.

const int POT_PIN = {{pot}};

void setup() {
  Serial.begin(115200);
}

void loop() {
  int raw = analogRead(POT_PIN); // 0 to 4095
  int millivolts = analogReadMilliVolts(POT_PIN);
  Serial.printf("%4d  %.2f V\\n", raw, millivolts / 1000.0);
  delay(100);
}
`,
    },
    {
      name: 'I2C scanner',
      code: `// Lists the addresses of I2C devices on SDA (GPIO {{sda}}) and SCL (GPIO {{scl}}). Monitor at 115200 baud.

#include <Wire.h>

void setup() {
  Serial.begin(115200);
  Wire.begin();
}

void loop() {
  int found = 0;
  Serial.println("Scanning...");
  for (byte address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      Serial.printf("Found a device at 0x%02X\\n", address);
      found++;
    }
  }
  if (found == 0) Serial.println("No devices found. Check the wiring and pull-up resistors.");
  delay(3000);
}
`,
    },
    {
      name: 'Scan for Wi-Fi',
      code: `// Lists nearby Wi-Fi networks every 10 seconds. Monitor at 115200 baud.

#include <WiFi.h>

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
}

void loop() {
  int n = WiFi.scanNetworks();
  Serial.printf("%d networks found\\n", n);
  for (int i = 0; i < n; i++) {
    Serial.printf("%2d  %4d dBm  %s%s\\n", i + 1, WiFi.RSSI(i), WiFi.SSID(i).c_str(),
                  WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? "  (open)" : "");
  }
  WiFi.scanDelete();
  delay(10000);
}
`,
    },
  ],
  c: [
    {
      name: 'Blink and print',
      code: `// Blinks the LED and prints a counter over USB serial.
// After flashing, open the Monitor tab and connect to the Pico.

#include <stdio.h>
#include "pico/stdlib.h"

int main() {
    stdio_init_all();
#ifdef PICO_DEFAULT_LED_PIN
    gpio_init(PICO_DEFAULT_LED_PIN);
    gpio_set_dir(PICO_DEFAULT_LED_PIN, GPIO_OUT);
#endif
    int count = 0;
    while (true) {
#ifdef PICO_DEFAULT_LED_PIN
        gpio_put(PICO_DEFAULT_LED_PIN, count % 2);
#endif
        printf("Hello from PocketFlash %d\\n", count++);
        sleep_ms(500);
    }
}
`,
    },
    {
      name: 'Read a button',
      code: `// Prints when a button between GP15 and GND is pressed or released.

#include <stdio.h>
#include "pico/stdlib.h"

#define BUTTON_PIN 15

int main() {
    stdio_init_all();
    gpio_init(BUTTON_PIN);
    gpio_set_dir(BUTTON_PIN, GPIO_IN);
    gpio_pull_up(BUTTON_PIN);

    bool last = true;
    while (true) {
        bool now = gpio_get(BUTTON_PIN);
        if (now != last) {
            printf(now ? "Released\\n" : "Pressed\\n");
            last = now;
        }
        sleep_ms(10);
    }
}
`,
    },
    {
      name: 'Fade with PWM',
      code: `// Fades the LED up and down with PWM. On a Pico W, wire an LED to GP15 and change LED_PIN.

#include "pico/stdlib.h"
#include "hardware/pwm.h"

#ifdef PICO_DEFAULT_LED_PIN
#define LED_PIN PICO_DEFAULT_LED_PIN
#else
#define LED_PIN 15
#endif

int main() {
    stdio_init_all(); // keeps USB serial on, so PocketFlash can restart the Pico for the next flash
    gpio_set_function(LED_PIN, GPIO_FUNC_PWM);
    uint slice = pwm_gpio_to_slice_num(LED_PIN);
    pwm_set_wrap(slice, 255);
    pwm_set_enabled(slice, true);

    while (true) {
        for (int level = 0; level <= 255; level++) {
            pwm_set_gpio_level(LED_PIN, level * level / 255); // squared, so it looks even to the eye
            sleep_ms(4);
        }
        for (int level = 255; level >= 0; level--) {
            pwm_set_gpio_level(LED_PIN, level * level / 255);
            sleep_ms(4);
        }
    }
}
`,
    },
    {
      name: 'Read an analog pin',
      code: `// Prints the voltage on GP26 (ADC 0) and the chip's temperature ten times a second.
// Connect a potentiometer's middle pin to GP26 and its outer pins to 3V3 and GND.

#include <stdio.h>
#include "pico/stdlib.h"
#include "hardware/adc.h"

int main() {
    stdio_init_all();
    adc_init();
    adc_gpio_init(26);
    adc_set_temp_sensor_enabled(true);
    const float volts_per_step = 3.3f / 4096;

    while (true) {
        adc_select_input(0);
        uint16_t raw = adc_read();
        adc_select_input(NUM_ADC_CHANNELS - 1); // the temperature sensor is the last input
        float t = 27 - (adc_read() * volts_per_step - 0.706f) / 0.001721f;
        printf("%4u  %.2f V  chip at %.1f C\\n", raw, raw * volts_per_step, t);
        sleep_ms(100);
    }
}
`,
    },
    {
      name: 'I2C scanner',
      code: `// Lists the addresses of I2C devices on GP4 (SDA) and GP5 (SCL).

#include <stdio.h>
#include "pico/stdlib.h"
#include "hardware/i2c.h"

#define SDA_PIN 4
#define SCL_PIN 5

int main() {
    stdio_init_all();
    i2c_init(i2c0, 100 * 1000);
    gpio_set_function(SDA_PIN, GPIO_FUNC_I2C);
    gpio_set_function(SCL_PIN, GPIO_FUNC_I2C);
    gpio_pull_up(SDA_PIN);
    gpio_pull_up(SCL_PIN);

    while (true) {
        int found = 0;
        printf("Scanning...\\n");
        for (int address = 0x08; address < 0x78; address++) {
            uint8_t byte;
            if (i2c_read_timeout_us(i2c0, address, &byte, 1, false, 10000) >= 0) {
                printf("Found a device at 0x%02X\\n", address);
                found++;
            }
        }
        if (found == 0) printf("No devices found. Check the wiring and pull-up resistors.\\n");
        sleep_ms(3000);
    }
}
`,
    },
  ],
};

/** An example's code for a board, with the board's pins filled in. */
export function exampleCode(example, board) {
  return example.code.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    const pin = board.pins?.[name];
    if (pin === undefined) throw new Error(`The ${board.name} has no "${name}" pin for the ${example.name} example.`);
    return String(pin);
  });
}
