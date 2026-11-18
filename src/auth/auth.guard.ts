import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import type { UserRole } from '../generated/prisma/enums.js';
import { IS_PUBLIC_KEY, ROLES_KEY, type AuthUser } from './auth.decorators.js';

interface JwtPayload {
  sub: string;
  role: UserRole;
}

/** Global guard: verifies the Bearer JWT, then enforces @Roles(). Deny by default. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : undefined;

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      // Public route: a valid token only enriches the request (e.g. admins also see inactive items); never fails.
      if (token) {
        try {
          const payload = await this.jwt.verifyAsync<JwtPayload>(token);
          req.user = { id: payload.sub, role: payload.role };
        } catch {
          // ignore invalid/expired tokens on public routes
        }
      }
      return true;
    }

    if (!token) throw new AppException(ErrorCode.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new AppException(ErrorCode.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
    }
    req.user = { id: payload.sub, role: payload.role };

    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);
    if (roles && !roles.includes(payload.role)) {
      throw new AppException(ErrorCode.FORBIDDEN, HttpStatus.FORBIDDEN);
    }
    return true;
  }
}
