# The project every Pico build compiles. The server swaps in the user's code as src/main.c.
cmake_minimum_required(VERSION 3.13)

include($ENV{PICO_SDK_PATH}/external/pico_sdk_import.cmake)

project(app C CXX ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)

pico_sdk_init()

add_executable(app src/main.c)

# The libraries people reach for most often, so their #includes just work.
target_link_libraries(app
    pico_stdlib
    hardware_adc
    hardware_gpio
    hardware_i2c
    hardware_pio
    hardware_pwm
    hardware_spi
    hardware_timer
    hardware_uart
)

# printf goes over USB, so the Monitor tab can read it.
pico_enable_stdio_usb(app 1)
pico_enable_stdio_uart(app 0)

pico_add_extra_outputs(app)
