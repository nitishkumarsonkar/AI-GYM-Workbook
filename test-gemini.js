const apiKey = 'AIzaSyCKz2Mg8GEsT8A9Z60d7Y29ZhB49qz25y0';
const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + apiKey;
const prompt = `You are a certified personal trainer.

Goal: mass_gain
Return exactly 1 exercise recommendations.

User Context:
- Fitness Level: Unknown
- Bio constraints/equipment: None provided
- Recent Workouts (Last 7 days):
No recent workouts recorded.

Based on this context, return exactly 1 safe and personalized exercise recommendations.
IMPORTANT: DO NOT overtrain muscle groups heavily worked in the recent workouts. Tailor the exercises to their fitness level and equipment constraints mentioned in the bio.

Rules:
- Output MUST be valid JSON only (no markdown, no code fences).
- Each recommendation should be safe for a general healthy adult.
- Include a short rationale for why it fits the goal.
- Category must be one of: "gym", "cardio", "mobility", "mixed".

JSON schema:
{
  "goal": string,
  "recommendations": [
    {
      "name": string,
      "category": "gym"|"cardio"|"mobility"|"mixed",
      "primaryMuscles": string[] (optional),
      "equipment": string[] (optional),
      "sets": string (optional),
      "duration": string (optional),
      "steps": string[] (optional),
      "safetyTips": string[] (optional),
      "rationale": string (optional)
    }
  ]
}
`;

fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
      topP: 0.9,
      maxOutputTokens: 900,
      responseMimeType: 'application/json',
    },
  }),
})
.then(r => r.json())
.then(r => console.log(JSON.stringify(r, null, 2)))
.catch(e => console.error(e));
