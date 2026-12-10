// PocketFlash test for the Arduino Uno.
//
// Checks three things:
// 1. Flashing worked: the LED blinks 3 times fast, then pauses. A new Uno blinks
//    slowly once a second, so this pattern means the new program is running.
// 2. Serial out: every second it prints a count in the Monitor tab (9600 baud).
// 3. Serial in: type something in the Monitor and send it; the Uno sends it back.
//
// The build time printed at the start changes every time you build, so you can
// tell a fresh flash from an old one.

const unsigned long BLINK_ON = 100;   // ms the LED stays on in each blink
const unsigned long BLINK_OFF = 150;  // ms between the 3 blinks
const unsigned long PAUSE = 1000;     // ms after the 3 blinks

unsigned long lastPrint = 0;
unsigned long count = 0;
String received = "";

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
  Serial.println();
  Serial.println("PocketFlash test is running.");
  Serial.print("Built on ");
  Serial.print(__DATE__);
  Serial.print(" at ");
  Serial.println(__TIME__);
  Serial.println("Type something and send it, and I'll send it back.");
}

void loop() {
  blinkPattern();
  printCount();
  echo();
}

// 3 fast blinks, then a pause, without delay() so serial stays responsive
void blinkPattern() {
  const unsigned long cycle = 3 * (BLINK_ON + BLINK_OFF) + PAUSE;
  unsigned long t = millis() % cycle;
  bool on = false;
  if (t < 3 * (BLINK_ON + BLINK_OFF)) {
    on = (t % (BLINK_ON + BLINK_OFF)) < BLINK_ON;
  }
  digitalWrite(LED_BUILTIN, on ? HIGH : LOW);
}

void printCount() {
  if (millis() - lastPrint >= 1000) {
    lastPrint += 1000;
    count++;
    Serial.print("Running for ");
    Serial.print(count);
    Serial.println(count == 1 ? " second" : " seconds");
  }
}

void echo() {
  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (received.length() > 0) {
        Serial.print("You sent: ");
        Serial.println(received);
        received = "";
      }
    } else if (received.length() < 60) {
      received += c;
    }
  }
}
