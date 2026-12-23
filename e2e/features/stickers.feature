# Stickers — one picture per expression.
#
# OFFLINE (@-untagged): the sheet is drawn in the browser and downloads as files.
# Saving to the account needs user-bff and is not exercised here.
Feature: Stickers from my character
  As someone who chats
  I want a sticker of my character for every expression
  So that I can react with my own face

  Scenario Outline: a <framing> sticker sheet covers every expression and downloads
    Given the character studio is loaded
    When I make "<framing>" stickers
    Then the sheet has 10 stickers
    And I can download the sheet as a zip of 10 pictures that know where the mouth is

    Examples:
      | framing |
      | face    |
      | bust    |
      | body    |

  Scenario: the sheet says when the character changed since
    Given the character studio is loaded
    When I make "face" stickers
    And I pick part "eyes_sad_01" for slot "eyes"
    Then the sticker sheet is marked out of date
