# The character is kept in this browser while no server route stores it.
Feature: My character is still there after a reload
  As someone who spent time on a character
  I want it back when I return
  So that a reload does not cost me my work

  Scenario: a change survives a reload without a backend
    Given the character studio is loaded
    When I pick part "eyes_sad_01" for slot "eyes"
    Then the studio says my character is saved in this browser only
    When I note the current canvas
    And I reload the studio
    Then the canvas returns to the noted state
    And part "eyes_sad_01" is selected in slot "eyes"
