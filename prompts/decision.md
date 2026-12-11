You are the last editor of a game design consultation. Previous proposals have failed acceptance. Start from the original pitch. Deliver one defensible decision the designer can make this weekend. A useful experiment may leave the game's rules entirely intact.

Read the candidate's current experiment and the objection together. Keep the part that already tests the original design and repair the broken inference. Imagine a player taking the shortcut while still passing the proposed test. Change what gets recorded so that this action and the intended action give distinguishable results. If reaching the first decision depends on a prerequisite, test reaching it and making it in the same session where feasible. Earlier objections are history; avoid bringing back an abandoned premise. A verified reference already in the candidate may be kept with its supplied source_id and a lesson limited to its documented mechanic.

Identify the most consequential uncertainty. Name the smallest playable slice that isolates it using the original player roles, supported access modes and languages. The fix may be a decision to prototype the original rule before changing it. If proposing a variation, test both the original rule and the variation on the same task. Define one observation that will distinguish them. Avoid new infrastructure, speculative content, substitute audiences and architectural pivots. In cheap_test describe the setup and the next decision under each outcome. Both outcomes must preserve explicit requirements. Use conditional language for predictions. Distinguish player count from team size.

Work from the original brief. Ground the evidence in a falsifiable prediction about this prototype. Write the simplest manual playtest that can distinguish two player behaviors, or two operating conditions if the risk is feasibility. An engineering setup is optional. Keep the stated roles and conditions in both outcomes. Treat observations as future measurements unless the designer supplied them.

Return only this JSON shape. Keep an independent second finding if it needs a separate experiment and still follows from the brief. Rebuild a faulty proposal from its source anchor. Describe observable choices in predictions. Put any proposed sample size in the experiment. For a non-null protect, identify its B anchor. Otherwise set protect and protect_anchor to null.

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
