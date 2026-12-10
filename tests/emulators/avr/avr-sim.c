// An emulated Arduino for testing PocketFlash: an AVR at 16 MHz running a real Arduino bootloader (Optiboot,
// ATmegaBOOT or the Mega's STK500v2), in real time, with its UART on a pty (/tmp/simavr-uart0). SIGUSR1 resets it into the
// bootloader, the way DTR does through the reset capacitor. Changes on the LED pin are printed.
// Usage: avr-sim bootloader.hex [mcu] [LED port] [LED bit]
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <simavr/sim_avr.h>
#include <simavr/sim_hex.h>
#include <simavr/avr_ioport.h>
#include <simavr/avr_uart.h>
#include <simavr/parts/uart_pty.h>

static volatile sig_atomic_t reset_requested = 0;
static uart_pty_t uart_pty;
static avr_t *avr;
static uint32_t boot_base;

static void on_usr1(int sig) { (void)sig; reset_requested = 1; }
static volatile sig_atomic_t dump_requested = 0;
static void on_usr2(int sig) { (void)sig; dump_requested = 1; }

static double now_s(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return ts.tv_sec + ts.tv_nsec / 1e9;
}

static void led_changed(struct avr_irq_t *irq, uint32_t value, void *param) {
  (void)irq; (void)param;
  fprintf(stderr, "LED %s at %.3f s\n", value ? "on " : "off", avr->cycle / 16e6);
}

static void reset_into_bootloader(void) {
  avr_reset(avr);
  avr->pc = boot_base;
  avr->data[0x54] |= 0x02; // (0x54 is MCUSR on the ATmega328P and the ATmega2560 alike)
  // MCUSR: EXTRF, an external reset, which is what makes Optiboot wait for a sketch
}

int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: uno-sim bootloader.hex [mcu] [led port] [led bit]\n"); return 1; }
  const char *mcu = argc > 2 ? argv[2] : "atmega328p";
  char led_port = argc > 3 ? argv[3][0] : 'B';
  int led_bit = argc > 4 ? atoi(argv[4]) : 5;
  ihex_chunk_p chunks = NULL;
  int count = read_ihex_chunks(argv[1], &chunks);
  if (count <= 0) { fprintf(stderr, "can't read %s\n", argv[1]); return 1; }
  avr = avr_make_mcu_by_name(mcu);
  avr_init(avr);
  avr->frequency = 16000000;
  boot_base = chunks[0].baseaddr;
  for (int i = 0; i < count; i++) {
    memcpy(avr->flash + chunks[i].baseaddr, chunks[i].data, chunks[i].size);
    fprintf(stderr, "loaded %u bytes at 0x%04x\n", chunks[i].size, chunks[i].baseaddr);
  }
  avr->codeend = avr->flashend;
  avr->reset_pc = boot_base; // the BOOTRST fuse: every reset, watchdog ones too, starts in Optiboot
  avr->log = LOG_WARNING;

  // simavr naps on every UART status read while nothing is happening; with a bootloader that polls for
  // "transmit complete" (the Mega's) that slows it to ~50 bytes/s, so turn the naps off
  uint32_t flags = 0;
  avr_ioctl(avr, AVR_IOCTL_UART_GET_FLAGS('0'), &flags);
  flags &= ~AVR_UART_FLAG_POLL_SLEEP;
  avr_ioctl(avr, AVR_IOCTL_UART_SET_FLAGS('0'), &flags);
  uart_pty_init(avr, &uart_pty);
  uart_pty_connect(&uart_pty, '0');
  avr_irq_register_notify(avr_io_getirq(avr, AVR_IOCTL_IOPORT_GETIRQ(led_port), led_bit), led_changed, NULL);
  signal(SIGUSR1, on_usr1);
  signal(SIGUSR2, on_usr2);
  reset_into_bootloader();
  fprintf(stderr, "%s ready, bootloader at 0x%05x\n", mcu, boot_base);

  double start = now_s();
  uint64_t start_cycle = avr->cycle;
  for (;;) {
    if (reset_requested) {
      reset_requested = 0;
      reset_into_bootloader();
      fprintf(stderr, "reset at %.3f s\n", avr->cycle / 16e6);
      start = now_s();
      start_cycle = avr->cycle;
    }
    if (dump_requested) {
      dump_requested = 0;
      fprintf(stderr, "UCSR0A=%02x UCSR0B=%02x UCSR0C=%02x UBRR0=%u cycle=%llu pc=%05x\n", avr->data[0xC0], avr->data[0xC1], avr->data[0xC2],
              avr->data[0xC4] | (avr->data[0xC5] << 8), (unsigned long long)avr->cycle, avr->pc);
    }
    for (int i = 0; i < 2000; i++) {
      int state = avr_run(avr);
      if (state == cpu_Done || state == cpu_Crashed) { fprintf(stderr, "cpu stopped (%d)\n", state); return 1; }
    }
    // keep to real time, so the bootloader's timeout and the sketch's millis() mean what they say
    double ahead = (avr->cycle - start_cycle) / 16e6 - (now_s() - start);
    if (ahead > 0.002) usleep((useconds_t)(ahead * 1e6));
  }
}
