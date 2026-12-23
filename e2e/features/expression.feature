# Expression preview — swap eyes/brows/mouth layers at compose, PREVIEW ONLY.
#
# OFFLINE (@-untagged): expression presets are static `expressions/<id>.json` assets
# loaded at studio init. Selecting one applies its slot overrides at compose (the
# base character is NEVER mutated), so switching back to neutral restores the exact
# base composition — the scenario proves both directions against the canvas data URL.
Feature: Expression preview swaps face layers non-destructively
  As someone previewing expressions
  I want to try an expression and return to the base look unchanged
  So that previews never alter my saved character

  Scenario: previewing happy swaps the face; neutral restores the base canvas
    Given the character studio is loaded
    When I note the current canvas
    And I preview the "happy" expression
    Then the "happy" expression is active
    And the canvas layer changes
    When I preview the "neutral" expression
    Then the "neutral" expression is active
    And the canvas returns to the noted state

  # ALL FOUR presets (hardening sweep): every preset must activate, recompose,
  # and restore exactly — neutral is asserted via the restore leg of each row.
  Scenario Outline: the <id> preset activates, recomposes and restores
    Given the character studio is loaded
    When I note the current canvas
    And I preview the "<id>" expression
    Then the "<id>" expression is active
    And the canvas layer changes
    When I preview the "neutral" expression
    Then the "neutral" expression is active
    And the canvas returns to the noted state

    Examples:
      | id          |
      | happy       |
      | sad         |
      | angry       |
      | surprised   |
      | embarrassed |
      | thinking    |
      | wink        |
      | sleepy      |
      | smug        |

  # Every pack ships all ten expressions; menagerie stands in for the rest here,
  # and tools/validate-assets.mjs checks each pack's list.
  Scenario Outline: menagerie previews <id> and restores
    Given the character studio is loaded
    When I switch to the "menagerie-v1" pack expecting 12 slots
    And I note the current canvas
    And I preview the "<id>" expression
    Then the "<id>" expression is active
    And the canvas layer changes
    When I preview the "neutral" expression
    Then the canvas returns to the noted state

    Examples:
      | id          |
      | happy       |
      | sad         |
      | angry       |
      | surprised   |
      | embarrassed |
      | thinking    |
      | wink        |
      | sleepy      |
      | smug        |

  Scenario: an expression I make is kept in this browser and can be deleted
    Given the character studio is loaded
    When I note the current canvas
    And I make an expression called "Mischief" from "happy" with "eyes_wink_01" for "eyes"
    Then my expression "Mischief" is on show
    And the canvas layer changes
    When I preview the "neutral" expression
    Then the canvas returns to the noted state
    When I reload the studio
    Then my expression "Mischief" is listed
    When I delete my expression "Mischief"
    Then I have no expressions of my own
