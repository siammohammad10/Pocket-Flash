// Starter programs for each kind of board.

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
  ],
};
