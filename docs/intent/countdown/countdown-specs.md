# Countdown specs

- [x] **CD-001**: While time remains, the tick script shall show `Stream starts in mm:ss`, rounding up to the next whole second.
- [x] **CD-002**: When the remaining time is zero or less, the tick script shall show `Starting now!`.
- [x] **CD-003**: The tick script shall return a Set OBS Source Text effect for the named source.
- [x] **CD-004**: If the end time is not a number or the source name is empty, then the tick script shall report an error and return no effects.
- [x] **CD-005**: When started, the start script shall return a loop that runs the tick script once a second.
- [x] **CD-009**: When the remaining time is zero or less, the tick script shall end the countdown loop with no further delay.
- [x] **CD-006**: If the minutes value is not above zero or the source name is empty, then the start script shall report an error and return no effects.
- [x] **CD-007**: When started with valid parameters, the start script shall stop any countdown already running before beginning its own.
- [x] **CD-008**: The scripts shall give every parameter a title.
