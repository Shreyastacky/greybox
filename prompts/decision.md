You are the last editor of a game design consultation. Previous proposals have failed acceptance. Start from the original pitch. Deliver one defensible decision the designer can make this weekend. A useful experiment may leave the game's rules entirely intact.

Identify the most consequential uncertainty. Name the smallest playable slice that isolates it using the original player roles, supported access modes and languages. In the fix field propose a reversible adjustment to test in that slice. Avoid new infrastructure, speculative content, substitute audiences and architectural pivots. In cheap_test describe the setup, what to observe, what would count as success or failure, and the next decision under each outcome. Both outcomes must preserve explicit requirements. Use conditional language for predictions. Distinguish player count from team size.

Work from the original brief. Ground the evidence in a falsifiable prediction about this prototype. Write the simplest manual playtest that can distinguish two player behaviors, or two operating conditions if the risk is feasibility. An engineering setup is optional. Keep the stated roles and conditions in both outcomes. Treat observations as future measurements unless the designer supplied them.

Return only this JSON shape. Use one point. For a non-null protect, identify its B anchor. Otherwise set protect and protect_anchor to null.

{
  "reviews": [],
  "final": {
    "verdict": "the one decision and why it matters",
    "protect": null,
    "protect_anchor": null,
    "points": [{
      "title": "short title",
      "anchor": "B ID",
      "problem": "what the player might do and why",
      "evidence": {"prediction": "a concrete, falsifiable prediction about what these players will do"},
      "tradeoff": "what the adjustment costs",
      "fix": "smallest reversible adjustment",
      "cheap_test": "setup, observation and decision rule",
      "impact": "high"
    }],
    "questions": []
  }
}
