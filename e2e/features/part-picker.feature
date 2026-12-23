# Part picker — choose the part in each slot (B0 §3.2).
#
# OFFLINE (@-untagged): the picker mutates the root CharacterStateService slot
# selection; each control's aria-pressed reflects the live selection, and the
# selection is EXCLUSIVE (picking one part unpresses the previous; picking None
# unpresses every part).
#
# The preview shows each choice at once. It once could not: the pack's "neutral"
# expression replaced the chosen eyes, brows and mouth, so no face part a user
# picked was ever seen.
Feature: Part picker selects the part in each slot
  As someone building a layered character
  I want choosing a part to become the live selection for its slot
  So that the character definition reflects my choices

  Scenario: picking a different eyes part exclusively selects it
    Given the character studio is loaded
    When I note the current canvas
    And I pick part "eyes_happy_01" for slot "eyes"
    Then part "eyes_happy_01" is selected in slot "eyes"
    And part "eyes_round_01" is not selected in slot "eyes"
    And the canvas layer changes
    And the canvas renders a composed character

  Scenario: clearing an optional slot with None deselects its parts
    Given the character studio is loaded
    When I note the current canvas
    And I clear the "brows" slot with None
    Then the "brows" slot shows None selected
    And part "brows_neutral_01" is not selected in slot "brows"
    And the canvas layer changes

  Scenario: re-picking the original part restores the selection
    Given the character studio is loaded
    When I pick part "eyes_happy_01" for slot "eyes"
    Then part "eyes_happy_01" is selected in slot "eyes"
    When I pick part "eyes_round_01" for slot "eyes"
    Then part "eyes_round_01" is selected in slot "eyes"
    And part "eyes_happy_01" is not selected in slot "eyes"

  Scenario: a face slider moves the feature it sits under, and resets
    Given the character studio is loaded
    When I note the current canvas
    And I set the "eyes" "gap" slider to its highest
    Then the canvas layer changes
    When I reset the "eyes" sliders
    Then the canvas returns to the noted state
