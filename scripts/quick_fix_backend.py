# In backend/app/tasks/ecs_launcher.py, comment out the ENV_SETUP sending:

# Around line 55-58, comment out:
# if env or base_url:
#     env_msg = {"type": "ENV_SETUP", "env": env or {}, "baseUrl": base_url}
#     await ws.send_json(env_msg)
#     logger.info("Run %s: Sent environment setup", run_id)

# The runners will use environment variables from container startup instead
