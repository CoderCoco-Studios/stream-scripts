# Countdown specification

| ID | Requirement |
|---|---|
| CD-001 | While time remains, the tick script shall show `Stream starts in mm:ss`, rounding up to the next whole second. |
| CD-002 | When the remaining time is zero or less, the tick script shall show `Starting now!`. |
| CD-003 | The tick script shall return one Set OBS Source Text effect for the named source. |
| CD-004 | If the end time is not a number or the source name is empty, then the tick script shall report an error and return no effects. |
| CD-005 | When started, the start script shall return a loop that runs the tick script once a second and ends on zero. |
| CD-006 | If the minutes value is not above zero or the source name is empty, then the start script shall report an error and return no effects. |
