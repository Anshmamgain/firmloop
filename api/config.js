// GET /api/config: tells the page what this deployment can do. With no compiler configured the
// hosted page still plays the demos and, with your own key, plans, designs and writes the code.
export default function handler(_req, res) {
  res.setHeader("cache-control", "no-store");
  res.status(200).json({ compile: Boolean(process.env.COMPILER_URL), claude: null });
}
