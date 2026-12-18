const response = await fetch(`http://127.0.0.1:${process.env.CIRCLE_UI_PORT ?? 3000}/api/auth`)
process.exitCode = response.ok ? 0 : 1
