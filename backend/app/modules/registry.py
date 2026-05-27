from importlib import import_module

from app.modules.auth.router import router as auth_router
from app.modules.plans.router import router as plans_router
from app.modules.students.router import router as students_router
from app.modules.payments.router import router as payments_router


def register_module_routers(app):
    app.include_router(auth_router)
    app.include_router(plans_router)
    app.include_router(students_router)
    app.include_router(payments_router)


def import_optional_module(path):
    try:
        import_module(path)
    except ModuleNotFoundError as error:
        if error.name != path:
            raise


def import_module_models():
    import_optional_module("app.modules.auth.models")
    import_optional_module("app.modules.plans.models")
    import_optional_module("app.modules.students.models")
    import_optional_module("app.modules.payments.models")
