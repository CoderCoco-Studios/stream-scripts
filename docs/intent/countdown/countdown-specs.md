# Countdown specs

- [x] **CD-001**: While time remains, the tick script shall show the countdown text with its time tokens filled in, rounding up to the next whole second.
- [x] **CD-002**: When the remaining time is zero or less, the tick script shall show the finished text.
- [x] **CD-003**: The tick script shall return a Set OBS Source Text effect for the named source.
- [x] **CD-004**: If the end time is not a number or the source name is empty, then the tick script shall report an error and return no effects.
- [x] **CD-005**: When started, the start script shall return a loop that runs the tick script once a second.
- [x] **CD-009**: When the remaining time is zero or less, the tick script shall end the countdown loop with no further delay.
- [x] **CD-006**: If the minutes value is not above zero or the source name is empty, then the start script shall report an error and return no effects.
- [x] **CD-007**: When started with valid parameters, the start script shall stop any countdown already running before beginning its own.
- [x] **CD-008**: The scripts shall give every parameter a title.
- [x] **CD-010**: The tick script shall replace `{h}` with whole hours, `{m}` with minutes, `{mm}` with two-digit minutes and `{ss}` with two-digit seconds; where the countdown text has no `{h}`, minutes shall include the hours.
- [x] **CD-011**: The start script shall offer countdown text and finished text parameters and pass both to the tick script, an empty finished text leaving the source blank.
- [x] **CD-012**: If a text parameter is absent, or the countdown text is empty, then the scripts shall use `Stream starts in {mm}:{ss}` and `Starting now!` respectively.
