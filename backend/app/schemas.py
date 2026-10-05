from pydantic import BaseModel


class AuthCredentials(BaseModel):
    email: str
    password: str


class InviteRequest(BaseModel):
    email: str
