import { Module } from '@nestjs/common';
import { RbacCatalogController, UserRolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';

/** W2-F4: role/permission catalog and role assignments (the PermissionGuard itself is registered in AuthModule). */
@Module({
  controllers: [RbacCatalogController, UserRolesController],
  providers: [RolesService],
})
export class RbacModule {}
