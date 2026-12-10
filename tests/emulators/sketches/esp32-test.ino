// PocketFlash test for ESP32 boards: prints, counts every second, and echoes what it receives.
unsigned long lastPrint = 0;
unsigned long count = 0;
String received = "";

void setup() {
  Serial.begin(115200);
  delay(100);
  Serial.println();
  Serial.println("PocketFlash ESP32 test is running.");
  Serial.print("Chip: ");
  Serial.println(ESP.getChipModel());
}

void loop() {
  if (millis() - lastPrint >= 1000) {
    lastPrint += 1000;
    count++;
    Serial.print("Running for ");
    Serial.print(count);
    Serial.println(count == 1 ? " second" : " seconds");
  }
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
