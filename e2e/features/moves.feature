# Moves — every character breathes, blinks and can hold things.
#
# OFFLINE (@-untagged): the movement is CSS inside the picture and every file is
# made in the browser. No backend.
Feature: Characters that move
  As someone making a character
  I want it to move, hold things and travel as one moving file
  So that it feels alive wherever I use it

  Scenario Outline: a character from <pack> moves and holds what I give it
    Given the character studio is loaded on a device that allows motion
    When I switch to the art set "<pack>"
    Then the character is moving
    When I give it "<prop>" to hold and turn on "hearts"
    Then the character holds something and has hearts
    When I stop it moving
    Then the character is still

    Examples:
      | pack            | prop     |
      | base-anthro-v1  | orb      |
      | anime-v1        | book     |
      | menagerie-v1    | rocket   |
      | srd-taxonomy-v1 | shield   |

  Scenario Outline: the moving <kind> plays wherever it is opened
    Given the character studio is loaded on a device that allows motion
    When I download the moving "<kind>"
    Then the file moves by itself as "<kind>"

    Examples:
      | kind |
      | svg  |
      | png  |

  Scenario: a sheet of moving stickers
    Given the character studio is loaded on a device that allows motion
    When I ask for moving stickers
    And I make "face" stickers
    Then the sheet has 10 stickers
    And every sticker on the sheet moves and is under 1 MB
