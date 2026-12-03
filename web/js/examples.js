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

export const VERILOG_EXAMPLES = {
  icebreaker: [
    {
      name: 'Blink',
      code: `// Blinks the iCEBreaker's red and green LEDs in turn, about once a second.
// The port names match the board's pins (see the pin list in the README).

module top (
    input  CLK,     // 12 MHz
    output LEDR_N,  // red LED, on when low
    output LEDG_N   // green LED, on when low
);
    reg [23:0] counter = 0;

    always @(posedge CLK)
        counter <= counter + 1;

    assign LEDR_N = counter[23];
    assign LEDG_N = ~counter[23];
endmodule
`,
    },
    {
      name: 'Breathing LED (PWM)',
      code: `// Fades the green LED up and down with pulse-width modulation.

module top (
    input  CLK,     // 12 MHz
    output LEDG_N   // green LED, on when low
);
    reg [7:0] pwm = 0;        // counts 0 to 255 over and over
    reg [7:0] level = 0;      // how bright, 0 to 255
    reg       rising = 1;
    reg [15:0] slow = 0;      // steps the brightness about 180 times a second

    always @(posedge CLK) begin
        pwm <= pwm + 1;
        slow <= slow + 1;
        if (slow == 0) begin
            if (rising && level == 255) rising <= 0;
            else if (!rising && level == 0) rising <= 1;
            else level <= rising ? level + 1 : level - 1;
        end
    end

    assign LEDG_N = !(pwm < level);
endmodule
`,
    },
    {
      name: 'Button toggles an LED',
      code: `// Each press of the user button turns the green LED on or off.
// The button pulls BTN_N low; the pin's pull-up keeps it high otherwise.

module top (
    input  CLK,     // 12 MHz
    input  BTN_N,
    output LEDG_N,
    output LEDR_N
);
    // turn on the pin's pull-up resistor
    wire btn_n;
    SB_IO #(.PIN_TYPE(6'b0000_01), .PULLUP(1'b1)) button (
        .PACKAGE_PIN(BTN_N),
        .D_IN_0(btn_n)
    );

    // debounce: only believe the button after it holds still for about 10 ms
    reg [16:0] stable_for = 0;
    reg pressed = 0;
    reg led = 0;
    always @(posedge CLK) begin
        if (!btn_n == pressed) stable_for <= 0;
        else if (stable_for == 120000) begin
            pressed <= !btn_n;
            if (!btn_n) led <= !led;  // act on the press, not the release
            stable_for <= 0;
        end else stable_for <= stable_for + 1;
    end

    assign LEDG_N = !led;
    assign LEDR_N = !pressed;  // red while the button is held
endmodule
`,
    },
    {
      name: 'Count on the snap-off LEDs',
      code: `// Counts in binary on LED1 to LED5, the snap-off board in PMOD 2, about 3 counts a second.

module top (
    input  CLK,  // 12 MHz
    output LED1, LED2, LED3, LED4, LED5
);
    reg [26:0] counter = 0;

    always @(posedge CLK)
        counter <= counter + 1;

    assign {LED5, LED4, LED3, LED2, LED1} = counter[26:22];
endmodule
`,
    },
  ],
  upduino: [
    {
      name: 'Rainbow',
      code: `// Steps the UPduino's RGB LED through its colors.
// The UPduino's 12 MHz clock needs a jumper, so this uses the FPGA's own oscillator.

module top (
    output led_red,
    output led_green,
    output led_blue
);
    wire clk;
    SB_HFOSC #(.CLKHF_DIV("0b10")) osc (  // 48 MHz divided by 4: 12 MHz
        .CLKHFPU(1'b1),
        .CLKHFEN(1'b1),
        .CLKHF(clk)
    );

    reg [25:0] counter = 0;
    always @(posedge clk)
        counter <= counter + 1;

    // The LED pins can only be driven through the RGB driver block.
    SB_RGBA_DRV #(
        .CURRENT_MODE("0b1"),        // half current: plenty bright
        .RGB0_CURRENT("0b000001"),
        .RGB1_CURRENT("0b000001"),
        .RGB2_CURRENT("0b000001")
    ) rgb (
        .CURREN(1'b1),
        .RGBLEDEN(1'b1),
        .RGB0PWM(counter[23]),
        .RGB1PWM(counter[24]),
        .RGB2PWM(counter[25]),
        .RGB0(led_green),
        .RGB1(led_blue),
        .RGB2(led_red)
    );
endmodule
`,
    },
    {
      name: 'Breathing LED (PWM)',
      code: `// Fades the blue LED up and down with pulse-width modulation.

module top (
    output led_red,
    output led_green,
    output led_blue
);
    wire clk;
    SB_HFOSC #(.CLKHF_DIV("0b10")) osc (.CLKHFPU(1'b1), .CLKHFEN(1'b1), .CLKHF(clk));  // 12 MHz

    reg [7:0] pwm = 0;
    reg [7:0] level = 0;
    reg       rising = 1;
    reg [15:0] slow = 0;

    always @(posedge clk) begin
        pwm <= pwm + 1;
        slow <= slow + 1;
        if (slow == 0) begin
            if (rising && level == 255) rising <= 0;
            else if (!rising && level == 0) rising <= 1;
            else level <= rising ? level + 1 : level - 1;
        end
    end

    SB_RGBA_DRV #(
        .CURRENT_MODE("0b1"),
        .RGB0_CURRENT("0b000001"),
        .RGB1_CURRENT("0b000001"),
        .RGB2_CURRENT("0b000001")
    ) rgb (
        .CURREN(1'b1),
        .RGBLEDEN(1'b1),
        .RGB0PWM(1'b0),
        .RGB1PWM(pwm < level),
        .RGB2PWM(1'b0),
        .RGB0(led_green),
        .RGB1(led_blue),
        .RGB2(led_red)
    );
endmodule
`,
    },
    {
      name: 'Read a button',
      code: `// Lights the LED red while a button between header pin 2 and GND is pressed, green otherwise.

module top (
    input  gpio_2,
    output led_red,
    output led_green,
    output led_blue
);
    // turn on the pin's pull-up resistor, so it reads high until the button pulls it low
    wire pin;
    SB_IO #(.PIN_TYPE(6'b0000_01), .PULLUP(1'b1)) button (
        .PACKAGE_PIN(gpio_2),
        .D_IN_0(pin)
    );
    wire pressed = !pin;

    SB_RGBA_DRV #(
        .CURRENT_MODE("0b1"),
        .RGB0_CURRENT("0b000001"),
        .RGB1_CURRENT("0b000001"),
        .RGB2_CURRENT("0b000001")
    ) rgb (
        .CURREN(1'b1),
        .RGBLEDEN(1'b1),
        .RGB0PWM(!pressed),
        .RGB1PWM(1'b0),
        .RGB2PWM(pressed),
        .RGB0(led_green),
        .RGB1(led_blue),
        .RGB2(led_red)
    );
endmodule
`,
    },
  ],
};

// MSP430FR6989 LaunchPad: LED1 (red) on P1.0, LED2 (green) on P9.7, buttons S1 on P1.1 and S2 on P1.2,
// and the LaunchPad's USB serial port (the backchannel UART) on eUSCI_A1, P3.4 and P3.5.
EXAMPLES.msp430fr6989 = [
  {
    name: 'Blink',
    code: `// Blinks the LaunchPad's red and green LEDs in turn.

#include <msp430.h>

int main(void) {
    WDTCTL = WDTPW | WDTHOLD;   // stop the watchdog timer
    P1DIR |= BIT0;              // LED1, red, on P1.0
    P9DIR |= BIT7;              // LED2, green, on P9.7
    P1OUT |= BIT0;
    P9OUT &= ~BIT7;
    PM5CTL0 &= ~LOCKLPM5;       // FRAM chips start with their pins locked; unlock them

    for (;;) {
        P1OUT ^= BIT0;
        P9OUT ^= BIT7;
        __delay_cycles(500000);  // about half a second at the 1 MHz the chip starts with
    }
}
`,
  },
  {
    name: 'Buttons light the LEDs',
    code: `// The red LED is on while S1 is held, the green one while S2 is held.

#include <msp430.h>

int main(void) {
    WDTCTL = WDTPW | WDTHOLD;
    P1DIR |= BIT0;              // red LED
    P9DIR |= BIT7;              // green LED
    P1DIR &= ~(BIT1 | BIT2);    // S1 on P1.1, S2 on P1.2
    P1REN |= BIT1 | BIT2;       // the buttons connect to ground, so turn on pull-up resistors
    P1OUT |= BIT1 | BIT2;
    PM5CTL0 &= ~LOCKLPM5;

    for (;;) {
        if (P1IN & BIT1) P1OUT &= ~BIT0; else P1OUT |= BIT0;
        if (P1IN & BIT2) P9OUT &= ~BIT7; else P9OUT |= BIT7;
    }
}
`,
  },
  {
    name: 'Timer interrupt',
    code: `// Toggles the red LED twice a second from a timer interrupt, while the CPU sleeps in between.

#include <msp430.h>

int main(void) {
    WDTCTL = WDTPW | WDTHOLD;
    P1DIR |= BIT0;
    P1OUT &= ~BIT0;
    PM5CTL0 &= ~LOCKLPM5;

    // SMCLK from the 1 MHz DCO
    CSCTL0_H = CSKEY_H;
    CSCTL1 = DCOFSEL_0;
    CSCTL2 = SELA__VLOCLK | SELS__DCOCLK | SELM__DCOCLK;
    CSCTL3 = DIVA__1 | DIVS__1 | DIVM__1;
    CSCTL0_H = 0;

    // Timer A0 counts SMCLK / 8 = 125 kHz up to 62500: an interrupt every half second
    TA0CCR0 = 62500 - 1;
    TA0CCTL0 = CCIE;
    TA0CTL = TASSEL__SMCLK | ID__8 | MC__UP | TACLR;

    __bis_SR_register(LPM0_bits | GIE);  // sleep with interrupts on
}

void __attribute__((interrupt(TIMER0_A0_VECTOR))) timer_a0(void) {
    P1OUT ^= BIT0;
}
`,
  },
  {
    name: 'Hello over serial',
    code: `// Prints a counter every second over the LaunchPad's USB serial port.
// Open the Monitor tab at 9600 baud and connect to the LaunchPad (not the adapter used for flashing).

#include <msp430.h>
#include <stdio.h>

static void uart_print(const char *s) {
    while (*s) {
        while (!(UCA1IFG & UCTXIFG)) {}
        UCA1TXBUF = *s++;
    }
}

int main(void) {
    WDTCTL = WDTPW | WDTHOLD;
    P1DIR |= BIT0;
    P3SEL0 |= BIT4 | BIT5;      // P3.4 and P3.5 to eUSCI_A1: the LaunchPad's backchannel UART
    P3SEL1 &= ~(BIT4 | BIT5);
    PM5CTL0 &= ~LOCKLPM5;

    CSCTL0_H = CSKEY_H;         // SMCLK = 1 MHz
    CSCTL1 = DCOFSEL_0;
    CSCTL2 = SELA__VLOCLK | SELS__DCOCLK | SELM__DCOCLK;
    CSCTL3 = DIVA__1 | DIVS__1 | DIVM__1;
    CSCTL0_H = 0;

    UCA1CTLW0 = UCSWRST | UCSSEL__SMCLK;
    UCA1BRW = 6;                                 // 9600 baud from 1 MHz, from TI's baud rate table
    UCA1MCTLW = UCOS16 | UCBRF_8 | 0x2000;
    UCA1CTLW0 &= ~UCSWRST;

    char line[40];
    for (unsigned count = 0;; count++) {
        snprintf(line, sizeof line, "Hello from PocketFlash %u\\r\\n", count);
        uart_print(line);
        P1OUT ^= BIT0;
        __delay_cycles(1000000);
    }
}
`,
  },
];
Object.assign(EXAMPLES, VERILOG_EXAMPLES);

/** An example's code for a board, with the board's pins filled in. */
export function exampleCode(example, board) {
  return example.code.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    const pin = board.pins?.[name];
    if (pin === undefined) throw new Error(`The ${board.name} has no "${name}" pin for the ${example.name} example.`);
    return String(pin);
  });
}
